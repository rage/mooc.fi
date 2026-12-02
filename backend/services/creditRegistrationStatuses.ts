import axios from "axios"
import DataLoader from "dataloader"
import { chunk } from "lodash"
import { Logger } from "winston"

import { COURSES_BASE_URL, COURSES_HANDOFF_SECRET } from "../config"
import { isUuid } from "../util/guards"
import { requestErrorLogFields } from "../util/requestErrorLogFields"

const STATUSES_PATH = "/api/v0/moocfi/credit-registration-statuses"
const STATUSES_TIMEOUT_MS = 3_000
const MAX_IDS_PER_REQUEST = 100
const BATCH_WINDOW_MS = 20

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
  const response = await axios.post<{ completions?: unknown }>(
    new URL(STATUSES_PATH, COURSES_BASE_URL).href,
    { moocfi_completion_ids: completionIds },
    {
      headers: { Authorization: `Bearer ${COURSES_HANDOFF_SECRET}` },
      timeout: STATUSES_TIMEOUT_MS,
      maxRedirects: 0,
    },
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
export const createCreditRegistrationStatusLoader = (logger: Logger) =>
  new DataLoader<string, CoursesCompletionStatus | null>(
    async (completionIds) => {
      if (!COURSES_BASE_URL || !COURSES_HANDOFF_SECRET) {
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
    // Completions of a page resolve after their own database reads, not all in one tick.
    { batchScheduleFn: (callback) => setTimeout(callback, BATCH_WINDOW_MS) },
  )
