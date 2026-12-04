import axios from "axios"
import DataLoader from "dataloader"
import { chunk } from "lodash"
import * as winston from "winston"

import type { Context } from "../context"
import { Completion } from "../generated/prisma"
import {
  isCompletedBeforeCutoff,
  isTakenOver,
} from "../util/completedBeforeCutoff"
import { isUuid } from "../util/guards"
import { requestErrorLogFields } from "../util/requestErrorLogFields"
import {
  coursesMoocFiUrl,
  isCoursesMoocFiConfigured,
  postToCoursesMoocFi,
} from "./coursesMoocFi"

const STATUSES_PATH = "/api/v0/moocfi/credit-registration-statuses"
const STATUSES_TIMEOUT_MS = 3_000
const MAX_IDS_PER_REQUEST = 100

const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json(),
  ),
  defaultMeta: { service: "credit-registration-statuses" },
  transports: [new winston.transports.Console()],
})

/**
 * courses.mooc.fi's admin timeline steps. Mirrors the serialization of its `TimelineStep`
 * (models/src/library/credit_registration/timeline.rs); a step missing here reads as unknown.
 */
export const CREDIT_REGISTRATION_STEPS = [
  "course_not_registrable_yet",
  "waiting_for_student_number",
  "held_for_course_code",
  "looking_for_enrolment",
  "waiting_for_enrolment",
  "sending",
  "answer_unclear",
  "waiting_for_assessment_item",
  "waiting_for_course_unit",
  "registered",
  "already_in_sisu",
  "better_grade_in_sisu",
  "recorded_wrongly",
  "needs_a_person",
  "not_registering",
  "no_longer_registrable",
] as const

/** One of {@link CREDIT_REGISTRATION_STEPS}. */
export type CreditRegistrationStep = (typeof CREDIT_REGISTRATION_STEPS)[number]

/** Where one Sisu course code of a completion is in courses.mooc.fi's credit registration. */
export interface CoursesCodeStatus {
  course_code: string
  credit_registration_id: string | null
  /** Null when courses.mooc.fi reports a step mooc.fi doesn't know. */
  step: CreditRegistrationStep | null
  waits_for_course_code: string | null
}

/** A completion courses.mooc.fi has taken up, from when the student first opened it there. */
export interface CoursesCompletionStatus {
  opened_at: Date
  codes: CoursesCodeStatus[]
}

const isStep = (value: unknown): value is CreditRegistrationStep =>
  CREDIT_REGISTRATION_STEPS.includes(value as CreditRegistrationStep)

const isOptionalString = (value: unknown): value is string | null =>
  value === null || value === undefined || typeof value === "string"

const parseCodeStatus = (code: any): CoursesCodeStatus => {
  if (
    typeof code?.course_code !== "string" ||
    !isOptionalString(code.waits_for_course_code) ||
    !(
      code.credit_registration_id == null || isUuid(code.credit_registration_id)
    )
  ) {
    throw new Error("courses.mooc.fi answered with an unknown code status")
  }
  return {
    course_code: code.course_code,
    credit_registration_id: code.credit_registration_id ?? null,
    step: isStep(code.step) ? code.step : null,
    waits_for_course_code: code.waits_for_course_code ?? null,
  }
}

const fetchChunk = async (completionIds: string[]) => {
  const response = await postToCoursesMoocFi<{ completions?: unknown }>(
    STATUSES_PATH,
    { moocfi_completion_ids: completionIds },
    { timeoutMs: STATUSES_TIMEOUT_MS },
  )
  const { completions } = response.data
  if (!Array.isArray(completions)) {
    throw new Error("courses.mooc.fi answered without completions")
  }

  const statuses = new Map<string, CoursesCompletionStatus>()
  for (const completion of completions) {
    const openedAt =
      typeof completion?.opened_at === "string"
        ? new Date(completion.opened_at)
        : null
    if (
      typeof completion?.moocfi_completion_id !== "string" ||
      !openedAt ||
      isNaN(openedAt.getTime()) ||
      !Array.isArray(completion.codes)
    ) {
      throw new Error("courses.mooc.fi answered with an unknown completion")
    }
    statuses.set(completion.moocfi_completion_id.toLowerCase(), {
      opened_at: openedAt,
      codes: completion.codes.map(parseCodeStatus),
    })
  }
  return statuses
}

/**
 * Loads courses.mooc.fi's credit registration status by mooc.fi completion id, in one request per
 * up to 100 ids. Resolves `null` for a completion courses.mooc.fi has not taken up, meaning the
 * student has not started its registration; rejects when courses.mooc.fi can't be asked or is
 * not configured.
 */
export const createCreditRegistrationStatusLoader = () =>
  new DataLoader<string, CoursesCompletionStatus | null>(
    async (completionIds) => {
      if (!isCoursesMoocFiConfigured()) {
        const error = new Error("courses.mooc.fi is not configured")
        return completionIds.map(() => error)
      }

      const results: Array<CoursesCompletionStatus | null | Error> = []
      // One at a time, so an unbounded query can't fire many requests at once.
      for (const ids of chunk(completionIds, MAX_IDS_PER_REQUEST)) {
        try {
          const statuses = await fetchChunk(ids)
          results.push(
            ...ids.map((id) => statuses.get(id.toLowerCase()) ?? null),
          )
        } catch (error) {
          // An axios error carries the request, including the secret, so log only the status.
          logger.warn("Credit registration status lookup failed", {
            ...requestErrorLogFields(error),
            message: axios.isAxiosError(error)
              ? undefined
              : String((error as Error)?.message),
          })
          const failure = new Error("courses.mooc.fi could not be asked")
          results.push(...ids.map(() => failure))
        }
      }
      return results
    },
  )

/** Who registers a completion's credits. */
export type CreditRegistrationHandler = "MOOC_FI" | "COURSES_MOOC_FI"

/** What admins are shown about a completion's credit registration. */
export interface CreditRegistrationStatus {
  handled_by: CreditRegistrationHandler
  lookup_failed: boolean
  not_started: boolean
  opened_at: Date | null
  codes: Array<{
    course_code: string
    step: CreditRegistrationStep | null
    waits_for_course_code: string | null
    url: string | null
  }>
}

const NOTHING_TO_REPORT: Omit<CreditRegistrationStatus, "handled_by"> = {
  lookup_failed: false,
  not_started: false,
  opened_at: null,
  codes: [],
}

const normalizeCourseCode = (code: string) => code.trim().toLowerCase()

const registrationUrl = (creditRegistrationId: string | null) =>
  creditRegistrationId
    ? coursesMoocFiUrl(
        `/manage/credit-registration/registrations/${creditRegistrationId}`,
      )
    : null

/**
 * The credit registration status of `completion`, asking courses.mooc.fi when it registers the
 * credits: dated on or after the cutoff, or taken over. Null when there is nothing to register or
 * the course hands nothing to courses.mooc.fi. Codes already registered on mooc.fi are left out.
 */
export const getCreditRegistrationStatus = async (
  completion: Pick<
    Completion,
    | "id"
    | "course_id"
    | "eligible_for_ects"
    | "completion_date"
    | "created_at"
    | "taken_over_at"
  >,
  ctx: Pick<Context, "loaders">,
): Promise<CreditRegistrationStatus | null> => {
  if (!completion.eligible_for_ects || !completion.course_id) {
    return null
  }
  const [course, registrations] = await Promise.all([
    ctx.loaders.course.load(completion.course_id),
    ctx.loaders.completionRegistrations.load(completion.id),
  ])
  // A completion can sit on a course that hands its completions on; the handler holds the cutoff.
  const handler = course?.completions_handled_by_id
    ? await ctx.loaders.course.load(course.completions_handled_by_id)
    : course
  const cutoff = handler?.credit_registration_delegated_at
  if (!cutoff) {
    return null
  }
  if (isCompletedBeforeCutoff(completion, cutoff) && !isTakenOver(completion)) {
    return { handled_by: "MOOC_FI", ...NOTHING_TO_REPORT }
  }

  const delegated = { handled_by: "COURSES_MOOC_FI" } as const
  // Registered without a code means registered as a whole, so courses.mooc.fi has nothing to add.
  if (registrations.some((registration) => !registration.course_code)) {
    return { ...delegated, ...NOTHING_TO_REPORT }
  }

  let status
  try {
    status = await ctx.loaders.creditRegistrationStatus.load(completion.id)
  } catch {
    return { ...delegated, ...NOTHING_TO_REPORT, lookup_failed: true }
  }
  if (!status) {
    // A registration recorded on mooc.fi shows the student did start it.
    return {
      ...delegated,
      ...NOTHING_TO_REPORT,
      not_started: registrations.length === 0,
    }
  }

  const registeredCodes = new Set(
    registrations.map((registration) =>
      normalizeCourseCode(registration.course_code!),
    ),
  )
  return {
    ...delegated,
    ...NOTHING_TO_REPORT,
    opened_at: status.opened_at,
    codes: status.codes
      .filter(
        (code) => !registeredCodes.has(normalizeCourseCode(code.course_code)),
      )
      .map((code) => ({
        course_code: code.course_code,
        step: code.step,
        waits_for_course_code: code.waits_for_course_code,
        url: registrationUrl(code.credit_registration_id),
      })),
  }
}
