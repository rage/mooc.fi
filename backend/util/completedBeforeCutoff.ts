import { Prisma } from "../generated/prisma"

/**
 * Completions dated before a credit registration cutoff; falls back to `created_at` when there is
 * no `completion_date`. Keep all forms in sync. `created_at` is a UTC timestamp without time zone.
 */
export const completedBeforeCutoffWhere = (
  cutoff: Date,
): Prisma.CompletionWhereInput => ({
  OR: [
    { completion_date: { lt: cutoff } },
    { completion_date: null, created_at: { lt: cutoff } },
  ],
})

/** Knex raw form of {@link completedBeforeCutoffWhere}, comparing to the handler course's cutoff. */
export const COMPLETED_BEFORE_HANDLER_CUTOFF_SQL = `(
  completion.completion_date < handler_course.credit_registration_delegated_at
  OR (
    completion.completion_date IS NULL
    AND completion.created_at < handler_course.credit_registration_delegated_at AT TIME ZONE 'UTC'
  )
)`

/** In-memory form of {@link completedBeforeCutoffWhere} for one completion. */
export const isCompletedBeforeCutoff = (
  completion: { completion_date: Date | null; created_at: Date },
  cutoff: Date,
) => (completion.completion_date ?? completion.created_at) < cutoff

/**
 * Completions of `courseId` whose student has none there that courses.mooc.fi has taken over
 * (`taken_over_at` passed): another completion of the same course would register the same credits
 * twice. Keep all forms in sync.
 */
export const notTakenOverWhere = (
  courseId: string,
  now: Date,
): Prisma.CompletionWhereInput => ({
  OR: [
    { user_id: null },
    {
      user: {
        completions: {
          none: { course_id: courseId, taken_over_at: { lte: now } },
        },
      },
    },
  ],
})

/** Knex raw form of {@link notTakenOverWhere}. */
export const NOT_TAKEN_OVER_SQL = `NOT EXISTS (
  SELECT 1
  FROM completion taken_over
  WHERE taken_over.user_id = completion.user_id
    AND taken_over.course_id = completion.course_id
    AND taken_over.taken_over_at <= now()
)`

/** Whether courses.mooc.fi has taken over this one completion. */
export const isTakenOver = (
  completion: { taken_over_at: Date | null },
  now: Date = new Date(),
) => completion.taken_over_at !== null && completion.taken_over_at <= now
