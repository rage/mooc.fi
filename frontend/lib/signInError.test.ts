import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { SignInError, toSignInError } from "./signInError"

describe("toSignInError", () => {
  it("reports a refused password as invalid credentials", async () => {
    const error = await toSignInError(
      Response.json({ error: "invalid_grant" }, { status: 400 }),
    )

    assert.ok(error instanceof SignInError)
    assert.equal(error.failure, "invalidCredentials")
  })

  it("reports TMC errors and outages as unavailable", async () => {
    for (const rejection of [
      new Response("Bad gateway", { status: 502 }),
      Response.json({ error: "invalid_client" }, { status: 401 }),
      new TypeError("Failed to fetch"),
    ]) {
      assert.equal((await toSignInError(rejection)).failure, "unavailable")
    }
  })
})
