/** Why a TMC password sign-in failed. */
export type SignInFailure = "invalidCredentials" | "unavailable"

/** Rejection of {@link signIn}'s password exchange, saying why it failed. */
export class SignInError extends Error {
  constructor(readonly failure: SignInFailure) {
    super(`TMC sign-in failed: ${failure}`)
    this.name = "SignInError"
  }
}

/**
 * Classifies a tmc-client-js `authenticate` rejection: the TMC `Response` for an error status,
 * otherwise a network error.
 *
 * `invalidCredentials` when TMC refuses the password (also when courses.mooc.fi, which checks
 * migrated accounts' passwords, is down); `unavailable` for anything else.
 */
export const toSignInError = async (
  rejection: unknown,
): Promise<SignInError> => {
  if (!(rejection instanceof Response)) {
    return new SignInError("unavailable")
  }
  const body: { error?: unknown } | null = await rejection
    .json()
    .catch(() => null)
  return new SignInError(
    body?.error === "invalid_grant" ? "invalidCredentials" : "unavailable",
  )
}
