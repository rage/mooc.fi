import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  InvalidCredentialsError,
  TmcHttpError,
  TmcNetworkError,
  TmcTimeoutError,
} from "tmc-client-js"

import { SignInError, toSignInError } from "./signInError"

describe("toSignInError", () => {
  it("reports a refused password as invalid credentials", () => {
    const error = toSignInError(
      new InvalidCredentialsError(400, "invalid_grant"),
    )

    assert.ok(error instanceof SignInError)
    assert.equal(error.failure, "invalidCredentials")
  })

  it("reports TMC errors and outages as unavailable", () => {
    for (const rejection of [
      new TmcHttpError(502),
      new TmcHttpError(401, "invalid_client"),
      new TmcNetworkError({ cause: new TypeError("Failed to fetch") }),
      new TmcTimeoutError(15_000),
      new Error("unexpected"),
    ]) {
      assert.equal(toSignInError(rejection).failure, "unavailable")
    }
  })
})
