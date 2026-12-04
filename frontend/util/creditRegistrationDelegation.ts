interface CutoffCourse {
  credit_registration_delegated_at?: string | null
}

interface DelegatableCompletion {
  completion_date?: string | null
  created_at?: string | null
  taken_over_at?: string | null
  course?:
    | (CutoffCourse & { completions_handled_by?: CutoffCourse | null })
    | null
}

/**
 * The cutoff that decides the completion: its course's handler's when it has one, else the
 * course's own, as the backend's getCreditRegistrationStatus reads it. `undefined` when not loaded.
 */
const cutoffOf = ({ course }: DelegatableCompletion) =>
  course?.completions_handled_by
    ? course.completions_handled_by.credit_registration_delegated_at
    : course?.credit_registration_delegated_at

interface ComparableCompletion {
  id: string
  completion_date?: string | null
  created_at?: string | null
  grade?: string | null
  tier?: number | null
  registered?: boolean | null
}

/**
 * Whether courses.mooc.fi has taken the completion over from the registrars, whether or not its
 * course hands registration on. Must match the backend's isTakenOver.
 */
export const isTakenOver = ({ taken_over_at }: DelegatableCompletion) =>
  Boolean(taken_over_at && new Date(taken_over_at) <= new Date())

/**
 * Whether the completion is taken over on a course known to hand nothing on, so nobody registers
 * it. A course whose cutoff was not loaded is not known to.
 */
export const isTakenOverWithoutRegistrar = (
  completion: DelegatableCompletion,
) => isTakenOver(completion) && cutoffOf(completion) === null

/**
 * Whether courses.mooc.fi registers this completion's credits: its course hands registration on,
 * and it is dated on or after the cutoff or taken over. Must match the backend's
 * getCreditRegistrationStatus.
 */
export const isRegisteredByCoursesMoocFi = (
  completion: DelegatableCompletion,
) => {
  const { completion_date, created_at } = completion
  const delegatedAt = cutoffOf(completion)
  if (!delegatedAt) {
    return false
  }
  const effectiveDate = completion_date ?? created_at
  return Boolean(
    isTakenOver(completion) ||
    (effectiveDate && new Date(effectiveDate) >= new Date(delegatedAt)),
  )
}

const PASS_WORDS = [
  "pass",
  "passed",
  "hyväksytty",
  "hyv",
  "godkänd",
  "accepted",
]
const FAIL_WORDS = ["fail", "failed", "hylätty", "hyl", "underkänd"]

/**
 * A free-text grade read as courses.mooc.fi reads it: "pass", "fail", "1"–"5", or null when not
 * recognised. No grade is a pass, as on a pass/fail course; on a numeric one courses.mooc.fi
 * cannot register it anyway.
 */
export const normalizeGrade = (grade?: string | null): string | null => {
  const normalized = (grade ?? "").trim().toLowerCase()
  if (normalized === "" || PASS_WORDS.includes(normalized)) {
    return "pass"
  }
  if (FAIL_WORDS.includes(normalized)) {
    return "fail"
  }
  const number = Number(normalized.replace(",", "."))
  if (number === 0) {
    return "fail"
  }
  return Number.isInteger(number) && number >= 1 && number <= 5
    ? String(number)
    : null
}

const effectiveTime = ({ completion_date, created_at }: ComparableCompletion) =>
  new Date(completion_date ?? created_at ?? 0).getTime()

/**
 * Whether courses.mooc.fi refuses to register `completion` because an earlier completion of the
 * same course, among `courseCompletions`, is registered with the same grade and tier. One dated
 * the same moment counts as earlier. Must match courses.mooc.fi's moocfi_registered_equivalent.
 */
export const hasRegisteredEquivalent = (
  completion: ComparableCompletion,
  courseCompletions: ComparableCompletion[],
) =>
  !completion.registered &&
  courseCompletions.some(
    (earlier) =>
      earlier.id !== completion.id &&
      Boolean(earlier.registered) &&
      effectiveTime(earlier) <= effectiveTime(completion) &&
      (earlier.tier ?? null) === (completion.tier ?? null) &&
      normalizeGrade(earlier.grade) === normalizeGrade(completion.grade),
  )

interface RegistrableCompletion extends DelegatableCompletion {
  completion_link?: string | null
  registered?: boolean | null
}

/**
 * The completion the registration page is about: completion link first, then the newest. One that
 * courses.mooc.fi registers counts only when it is registered already, so the page can say so, as
 * does every one once any completion of the course is taken over: registrars no longer take the
 * student's completions of it.
 */
export const pickRegistrableCompletion = <T extends RegistrableCompletion>(
  completions: T[],
) => {
  const isAnyTakenOver = completions.some((c) => isTakenOver(c))
  return completions
    .filter(
      (c) =>
        c.registered || (!isAnyTakenOver && !isRegisteredByCoursesMoocFi(c)),
    )
    .sort((a, b) => {
      if (a.completion_link && !b.completion_link) {
        return -1
      }
      if (!a.completion_link && b.completion_link) {
        return 1
      }
      const aDate = a.created_at ? new Date(a.created_at).getTime() : 0
      const bDate = b.created_at ? new Date(b.created_at).getTime() : 0
      return bDate - aDate
    })[0]
}

/** The completion courses.mooc.fi registers, if any still needs registering. */
export const findDelegatedCompletion = <
  T extends DelegatableCompletion &
    ComparableCompletion & { eligible_for_ects?: boolean | null },
>(
  completions: T[],
) =>
  // Decided per completion: one student can have completions on both sides of the cutoff.
  completions.find(
    (c) =>
      c.eligible_for_ects &&
      !c.registered &&
      isRegisteredByCoursesMoocFi(c) &&
      !hasRegisteredEquivalent(c, completions),
  )
