import { InvalidCredentialsError } from "tmc-client-js"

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
 * Classifies a tmc-client-js `signIn` rejection.
 *
 * `invalidCredentials` when TMC refuses the password (also when courses.mooc.fi, which checks
 * migrated accounts' passwords, is down); `unavailable` for anything else.
 */
export const toSignInError = (rejection: unknown): SignInError =>
  new SignInError(
    rejection instanceof InvalidCredentialsError
      ? "invalidCredentials"
      : "unavailable",
  )
