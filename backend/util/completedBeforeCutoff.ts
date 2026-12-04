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
 * Completions courses.mooc.fi has not taken over from the registrars: `taken_over_at` is unset or
 * still ahead. Keep all forms in sync.
 */
export const notTakenOverWhere = (now: Date): Prisma.CompletionWhereInput => ({
  OR: [{ taken_over_at: null }, { taken_over_at: { gt: now } }],
})

/** Knex raw form of {@link notTakenOverWhere}. */
export const NOT_TAKEN_OVER_SQL = `(
  completion.taken_over_at IS NULL
  OR completion.taken_over_at > now()
)`

/** Negated in-memory form of {@link notTakenOverWhere} for one completion. */
export const isTakenOver = (
  completion: { taken_over_at: Date | null },
  now: Date = new Date(),
) => completion.taken_over_at !== null && completion.taken_over_at <= now
