import { gql } from "graphql-request"
import nock from "nock"

import {
  FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
  FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
  FAKE_THIRD_USER_AUTHORIZATION_HEADERS,
  getTestContext,
  grantOwnership,
  setupTMCWithDefaultFakeUsers,
} from "../../../tests"
import { seed } from "../../../tests/data"

const COURSES_BASE_URL = "http://courses.test"
const STATUSES_PATH = "/api/v0/moocfi/credit-registration-statuses"

jest.mock("../../../config", () => ({
  ...jest.requireActual("../../../config"),
  COURSES_BASE_URL: "http://courses.test",
}))

const config = jest.requireMock("../../../config")

const ctx = getTestContext()

const COURSE_ID = "00000000-0000-0000-0000-000000000901"
const STUDENT_ID = "20000000000000000000000000000104"
const OTHER_STUDENT_IDS = [
  "20000000000000000000000000000102",
  "20000000000000000000000000000103",
  "20000000000000000000000000000105",
  "20000000000000000000000000000106",
]
const CUTOFF = new Date("2026-11-12T02:00:00.000Z")
const AFTER_CUTOFF = new Date("2026-11-20T10:00:00.000Z")

const NOT_STARTED_ID = "90100000-0000-0000-0000-000000000001"
const STARTED_ID = "90100000-0000-0000-0000-000000000002"
const BEFORE_CUTOFF_ID = "90100000-0000-0000-0000-000000000003"
const NOT_ELIGIBLE_ID = "90100000-0000-0000-0000-000000000004"
const REGISTERED_WHOLE_ID = "90100000-0000-0000-0000-000000000005"
const REGISTRATION_ID = "aaaaaaaa-0000-0000-0000-000000000001"

const completionsQuery = gql`
  query CompletionsWithStatus($course: String!) {
    completionsPaginated(course: $course, first: 50) {
      edges {
        node {
          id
          credit_registration_status {
            started
            opened_at
            codes {
              course_code
              step
              waits_for_course_code
              url
            }
          }
        }
      }
    }
  }
`

const unboundedCompletionsQuery = gql`
  query UnboundedCompletionsWithStatus($course: String!) {
    completions(course: $course) {
      id
      credit_registration_status {
        started
      }
    }
  }
`

const userCompletionsQuery = gql`
  query UserCompletionsWithStatus($upstream_id: Int!) {
    user(upstream_id: $upstream_id) {
      completions(course_slug: "delegated") {
        id
        credit_registration_status {
          started
        }
      }
    }
  }
`

const ownCompletionsQuery = gql`
  query OwnCompletionsWithStatus {
    currentUser {
      completions {
        id
        credit_registration_status {
          started
        }
      }
    }
  }
`

const statusById = (res: any) =>
  Object.fromEntries(
    res.completionsPaginated.edges.map(({ node }: any) => [
      node.id,
      node.credit_registration_status,
    ]),
  )

// The completions query lists one completion per user.
const createCompletion = (
  id: string,
  userId: string,
  data: { completion_date?: Date; eligible_for_ects?: boolean } = {},
) =>
  ctx.prisma.completion.create({
    data: {
      id,
      course: { connect: { id: COURSE_ID } },
      user: { connect: { id: userId } },
      email: "student@example.com",
      completion_date: AFTER_CUTOFF,
      ...data,
    },
  })

/** Answers the status lookup with `completions`, recording each request's ids. */
const replyWith = (completions: unknown[], requestedIds: string[][] = []) =>
  nock(COURSES_BASE_URL)
    .post(STATUSES_PATH, (body) => {
      requestedIds.push([...body.moocfi_completion_ids].sort())
      return true
    })
    .matchHeader("authorization", "Bearer handoff-secret")
    .reply(200, { completions })

describe("Completion.credit_registration_status", () => {
  setupTMCWithDefaultFakeUsers()

  beforeEach(async () => {
    await seed(ctx.prisma)
    config.COURSES_HANDOFF_SECRET = "handoff-secret"
    await ctx.prisma.course.create({
      data: {
        id: COURSE_ID,
        name: "delegated",
        slug: "delegated",
        start_date: new Date("2026-01-01T00:00:00.000Z"),
        teacher_in_charge_email: "t@mail.com",
        teacher_in_charge_name: "foo",
        credit_registration_delegated_at: CUTOFF,
      },
    })
    await createCompletion(NOT_STARTED_ID, STUDENT_ID)
    await createCompletion(STARTED_ID, OTHER_STUDENT_IDS[0])
    await createCompletion(BEFORE_CUTOFF_ID, OTHER_STUDENT_IDS[1], {
      completion_date: new Date("2026-11-01T00:00:00.000Z"),
    })
    await createCompletion(NOT_ELIGIBLE_ID, OTHER_STUDENT_IDS[2], {
      eligible_for_ects: false,
    })
    await createCompletion(REGISTERED_WHOLE_ID, OTHER_STUDENT_IDS[3])
    await ctx.prisma.completionRegistered.createMany({
      data: [
        {
          completion_id: STARTED_ID,
          course_id: COURSE_ID,
          user_id: OTHER_STUDENT_IDS[0],
          real_student_number: "012345678",
          course_code: "tkt210281",
        },
        {
          completion_id: REGISTERED_WHOLE_ID,
          course_id: COURSE_ID,
          user_id: OTHER_STUDENT_IDS[3],
          real_student_number: "012345678",
        },
      ],
    })
  })

  // Unused lookups must not leak into the next test; nock.cleanAll would also drop the fake TMC.
  afterEach(() => {
    const lookup = { host: "courses.test", method: "POST", path: STATUSES_PATH }
    while (nock.removeInterceptor(lookup)) {}
  })

  it("asks courses.mooc.fi once for the completions it registers", async () => {
    const requestedIds: string[][] = []
    replyWith(
      [
        {
          moocfi_completion_id: STARTED_ID,
          opened_at: "2026-11-21T08:00:00Z",
          codes: [
            {
              course_code: "TKT210281",
              credit_registration_id: null,
              step: "registered",
              waits_for_course_code: null,
            },
            {
              course_code: "TKT210282",
              credit_registration_id: REGISTRATION_ID,
              step: "sending",
              waits_for_course_code: "TKT210281",
            },
          ],
        },
      ],
      requestedIds,
    )

    const res = await ctx.client.request<any>(
      completionsQuery,
      { course: "delegated" },
      FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
    )

    expect(requestedIds).toEqual([[NOT_STARTED_ID, STARTED_ID].sort()])
    expect(statusById(res)).toEqual({
      [NOT_STARTED_ID]: { started: false, opened_at: null, codes: [] },
      [STARTED_ID]: {
        started: true,
        opened_at: "2026-11-21T08:00:00.000Z",
        codes: [
          {
            course_code: "TKT210282",
            step: "sending",
            waits_for_course_code: "TKT210281",
            url: `${COURSES_BASE_URL}/manage/credit-registration/registrations/${REGISTRATION_ID}`,
          },
        ],
      },
      [BEFORE_CUTOFF_ID]: null,
      [NOT_ELIGIBLE_ID]: null,
      [REGISTERED_WHOLE_ID]: { started: false, opened_at: null, codes: [] },
    })
  })

  it("asks for at most 100 completions at a time", async () => {
    await ctx.prisma.completion.createMany({
      data: Array.from({ length: 100 }, () => ({
        course_id: COURSE_ID,
        user_id: STUDENT_ID,
        email: "student@example.com",
        completion_date: AFTER_CUTOFF,
      })),
    })
    const requestedIds: string[][] = []
    replyWith([], requestedIds)
    replyWith([], requestedIds)

    await ctx.client.request<any>(
      userCompletionsQuery,
      { upstream_id: 3 },
      FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
    )

    expect(requestedIds.map((ids) => ids.length).sort((a, b) => a - b)).toEqual(
      [1, 100],
    )
  })

  it("is null for each completion when courses.mooc.fi fails", async () => {
    nock(COURSES_BASE_URL).post(STATUSES_PATH).reply(500, {})

    const res = await ctx.client.request<any>(
      completionsQuery,
      { course: "delegated" },
      FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
    )

    expect(statusById(res)[NOT_STARTED_ID]).toBeNull()
    expect(statusById(res)[STARTED_ID]).toBeNull()
    expect(statusById(res)[REGISTERED_WHOLE_ID]).toEqual({
      started: false,
      opened_at: null,
      codes: [],
    })
  })

  it("keeps a code whose step is unknown, without a step", async () => {
    replyWith([
      {
        moocfi_completion_id: STARTED_ID,
        opened_at: "2026-11-21T08:00:00Z",
        codes: [
          {
            course_code: "TKT210282",
            credit_registration_id: null,
            step: "something_new",
            waits_for_course_code: null,
          },
        ],
      },
    ])

    const res = await ctx.client.request<any>(
      completionsQuery,
      { course: "delegated" },
      FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
    )

    expect(statusById(res)[STARTED_ID]).toEqual({
      started: true,
      opened_at: "2026-11-21T08:00:00.000Z",
      codes: [
        {
          course_code: "TKT210282",
          step: null,
          waits_for_course_code: null,
          url: null,
        },
      ],
    })
  })

  it("is null when courses.mooc.fi answers without opened_at", async () => {
    replyWith([
      { moocfi_completion_id: STARTED_ID, opened_at: null, codes: [] },
    ])

    const res = await ctx.client.request<any>(
      completionsQuery,
      { course: "delegated" },
      FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
    )

    expect(statusById(res)[STARTED_ID]).toBeNull()
  })

  it("refuses unbounded completion lists without asking", async () => {
    const lookup = replyWith([])

    await expect(
      ctx.client.request(
        unboundedCompletionsQuery,
        { course: "delegated" },
        FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
      ),
    ).rejects.toThrow(/more than 50 objects/)
    expect(lookup.isDone()).toBe(false)
  })

  it("is null without asking when courses.mooc.fi is not configured", async () => {
    config.COURSES_HANDOFF_SECRET = undefined
    const lookup = replyWith([])

    const res = await ctx.client.request<any>(
      completionsQuery,
      { course: "delegated" },
      FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
    )

    expect(lookup.isDone()).toBe(false)
    expect(statusById(res)[NOT_STARTED_ID]).toBeNull()
  })

  it("refuses course owners", async () => {
    await grantOwnership(ctx.prisma, COURSE_ID)
    const lookup = replyWith([])

    await expect(
      ctx.client.request(
        completionsQuery,
        { course: "delegated" },
        FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
      ),
    ).rejects.toThrow(/Not authorized/)
    expect(lookup.isDone()).toBe(false)
  })

  it("refuses students on their own completions", async () => {
    const lookup = replyWith([])

    await expect(
      ctx.client.request(
        ownCompletionsQuery,
        {},
        FAKE_THIRD_USER_AUTHORIZATION_HEADERS,
      ),
    ).rejects.toThrow(/Not authorized/)
    expect(lookup.isDone()).toBe(false)
  })
})
