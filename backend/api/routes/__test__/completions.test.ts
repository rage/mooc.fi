import jwt from "jsonwebtoken"
import { orderBy } from "lodash"

import {
  createRequestHelpers,
  FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
  FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
  getTestContext,
  ID_REGEX,
  RequestGet,
  RequestPost,
  setupTMCWithDefaultFakeUsers,
} from "../../../tests"
import { seed } from "../../../tests/data"

jest.mock("../../../config", () => ({
  ...jest.requireActual("../../../config"),
  CREDIT_REGISTRATION_DELEGATE_ORG_SLUG: "test",
}))

const ctx = getTestContext()

const COURSE1_ID = "00000000-0000-0000-0000-000000000002"
// Equal to the completion_date of every seeded course1 completion.
const CUTOFF = new Date("1900-01-01T08:00:00.000Z")

const delegateCourse = (id: string, cutoff = CUTOFF) =>
  ctx.prisma.course.update({
    where: { id },
    data: { credit_registration_delegated_at: cutoff },
  })

const handleOwnCompletions = (id: string) =>
  ctx.prisma.course.update({
    where: { id },
    data: { completions_handled_by: { connect: { id } } },
  })

const createCompletion = (
  id: string,
  completion_date: Date | null,
  created_at: Date,
) =>
  ctx.prisma.completion.create({
    data: {
      id,
      course: { connect: { id: COURSE1_ID } },
      user: { connect: { id: "20000000000000000000000000000102" } },
      user_upstream_id: 1,
      email: "e@mail.com",
      eligible_for_ects: true,
      completion_date,
      created_at,
    },
  })

describe("API", () => {
  describe("/api/completions", () => {
    setupTMCWithDefaultFakeUsers()

    let getCompletions: (slug: string, registered?: boolean) => RequestGet
    let getCompletionInstructions: RequestGet
    let getCompletionTiers: RequestGet

    beforeEach(async () => {
      await seed(ctx.prisma)
      const { get } = createRequestHelpers(ctx.port)
      getCompletions = (slug: string, registered = false) =>
        get(
          `/api/completions/${slug}${
            registered ? `?registered=${registered}` : ""
          }`,
          {},
        )
      getCompletionInstructions = get(
        "/api/completionInstructions/course1/en",
        {},
      )
      getCompletionTiers = get("/api/completionTiers/course1", {})
    })

    it("errors on no auth", async () => {
      return getCompletions("course1")({})
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on non-existent organization", async () => {
      return getCompletions("course1")({
        headers: { Authorization: "Basic bogus" },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on non-basic authorization", async () => {
      return getCompletions("course1")({
        headers: FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on disabled organization", async () => {
      await ctx.prisma.organization.update({
        where: { secret_key: "kissa" },
        data: { disabled: true },
      })

      return getCompletions("course1")({
        headers: { Authorization: "Basic kissa" },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on non-existent course", async () => {
      return getCompletions("bogus")({
        headers: { Authorization: "Basic kissa" },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(404)
          expect(response.data.message).toContain("Course not found")
        })
    })

    it("returns correctly on course, skipping registered and showing duplicate completions", async () => {
      // Showing duplicate completions is important because students take exams multiple times and get multiple completions that way.
      const res = await getCompletions("course1")({
        headers: { Authorization: "Basic kissa" },
      })

      expect((res.data as any[]).map((c) => c.id).sort()).toEqual([
        "12400000-0000-0000-0000-000000000001",
        "30000000-0000-0000-0000-000000000102",
        "30000000-0000-0000-0000-000000000104",
        "30000000-0000-0000-0000-000000000105",
      ])
    })

    it("returns correctly on course alias, skipping registered and showing duplicate completions", async () => {
      // Showing duplicate completions is important because students take exams multiple times and get multiple completions that way.
      const res = await getCompletions("alias")({
        headers: { Authorization: "Basic kissa" },
      })

      expect((res.data as any[]).map((c) => c.id).sort()).toEqual([
        "12400000-0000-0000-0000-000000000001",
        "30000000-0000-0000-0000-000000000102",
        "30000000-0000-0000-0000-000000000104",
        "30000000-0000-0000-0000-000000000105",
      ])
    })

    it("returns correctly on course when registered query parameter is set, not skipping duplicate completions", async () => {
      const res = await getCompletions(
        "course1",
        true,
      )({
        headers: { Authorization: "Basic kissa" },
      })

      expect((res.data as any[]).map((c) => c.id).sort()).toEqual([
        "12400000-0000-0000-0000-000000000001",
        "30000000-0000-0000-0000-000000000102",
        "30000000-0000-0000-0000-000000000104",
        "30000000-0000-0000-0000-000000000105",
        "30000000-0000-0000-0000-000000000106",
      ])
    })

    it("returns correctly on course with a completion handler", async () => {
      const res = await getCompletions("handled")({
        headers: { Authorization: "Basic kissa" },
      })

      expect((res.data as any[]).map((c) => c.id).sort()).toEqual([
        "30000000-0000-0000-0000-000000000107",
      ])
    })

    it("returns only completions dated before the cutoff of a delegated course", async () => {
      await delegateCourse(COURSE1_ID)
      await createCompletion(
        "30000000-0000-0000-0000-000000000201",
        new Date("1899-12-31T00:00:00.000Z"),
        new Date("1900-01-02T00:00:00.000Z"),
      )
      await createCompletion(
        "30000000-0000-0000-0000-000000000202",
        null,
        new Date("1899-12-31T00:00:00.000Z"),
      )
      await createCompletion(
        "30000000-0000-0000-0000-000000000203",
        null,
        new Date("1900-01-02T00:00:00.000Z"),
      )

      for (const registered of [false, true]) {
        const res = await getCompletions(
          "course1",
          registered,
        )({
          headers: { Authorization: "Basic kissa" },
        })

        expect((res.data as any[]).map((c) => c.id).sort()).toEqual([
          "30000000-0000-0000-0000-000000000201",
          "30000000-0000-0000-0000-000000000202",
        ])
      }
    })

    it("leaves out completions taken over already, with their siblings", async () => {
      const takenOver = await ctx.prisma.completion.update({
        where: { id: "30000000-0000-0000-0000-000000000102" },
        data: { taken_over_at: new Date(Date.now() - 1000) },
      })
      const sibling = await createCompletion(
        "30000000-0000-0000-0000-000000000204",
        new Date("1900-01-02T00:00:00.000Z"),
        new Date("1900-01-02T00:00:00.000Z"),
      )
      expect(sibling.user_id).toEqual(takenOver.user_id)
      await ctx.prisma.completion.update({
        where: { id: "30000000-0000-0000-0000-000000000104" },
        data: { taken_over_at: new Date(Date.now() + 60_000) },
      })

      for (const registered of [false, true]) {
        const res = await getCompletions(
          "course1",
          registered,
        )({
          headers: { Authorization: "Basic kissa" },
        })

        expect((res.data as any[]).map((c) => c.id)).not.toContain(
          "30000000-0000-0000-0000-000000000102",
        )
        expect((res.data as any[]).map((c) => c.id)).not.toContain(sibling.id)
        expect((res.data as any[]).map((c) => c.id)).toContain(
          "30000000-0000-0000-0000-000000000104",
        )
      }
    })

    it("reads the cutoff from the completion handler", async () => {
      await delegateCourse("00000000-0000-0000-0000-000000000666")

      const res = await getCompletions("handled")({
        headers: { Authorization: "Basic kissa" },
      })

      expect(res.data).toEqual([])
    })

    it("returns course instructions", async () => {
      const res = await getCompletionInstructions({})

      expect(res.status).toBe(200)
    })

    it("returns course with multiple tiered registration links", async () => {
      const res = await getCompletionTiers({
        headers: FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
      })

      expect(res.status).toBe(200)
    })

    it("returns empty tier data when the course has no registration link", async () => {
      await ctx.prisma.openUniversityRegistrationLink.deleteMany({
        where: { course: { slug: "course1" } },
      })

      const res = await getCompletionTiers({
        headers: FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
      })

      expect(res.status).toBe(200)
      expect(res.data).toEqual({ tierData: [] })
    })
  })

  describe("/api/delegated-completions", () => {
    let getDelegatedCompletions: (
      courseId: string,
      upstreamId: number | string,
    ) => RequestGet

    beforeEach(async () => {
      await seed(ctx.prisma)
      const { get } = createRequestHelpers(ctx.port)
      getDelegatedCompletions = (courseId, upstreamId) =>
        get(`/api/delegated-completions/${courseId}/users/${upstreamId}`, {
          Authorization: "Basic kissa",
        })
    })

    it("errors on no auth", async () => {
      await delegateCourse(COURSE1_ID)
      return getDelegatedCompletions(
        COURSE1_ID,
        1,
      )({ headers: {} })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on an organization other than the delegate", async () => {
      await delegateCourse(COURSE1_ID)
      return getDelegatedCompletions(
        COURSE1_ID,
        1,
      )({ headers: { Authorization: "Basic koira" } })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(403)
        })
    })

    it("errors on a course that is not delegated", async () => {
      return getDelegatedCompletions(
        COURSE1_ID,
        1,
      )({})
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(404)
        })
    })

    it("errors on a malformed course id", async () => {
      return getDelegatedCompletions(
        "course1",
        1,
      )({})
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(400)
        })
    })

    it("returns the user's completions with every registration", async () => {
      await delegateCourse(COURSE1_ID)
      await ctx.prisma.completionRegistered.create({
        data: {
          completion: {
            connect: { id: "30000000-0000-0000-0000-000000000102" },
          },
          course: { connect: { id: COURSE1_ID } },
          user: { connect: { id: "20000000000000000000000000000102" } },
          organization: { connect: { id: "10000000000000000000000000000102" } },
          real_student_number: "12345",
          registration_date: new Date("2026-10-01T00:00:00.000Z"),
        },
      })

      const res = await getDelegatedCompletions(COURSE1_ID, 1)({})

      expect(res.status).toBe(200)
      expect(res.data).toEqual([
        {
          id: "30000000-0000-0000-0000-000000000102",
          course_id: COURSE1_ID,
          completion_date: "1900-01-01T08:00:00.000Z",
          created_at: "1900-01-01T08:00:00.000Z",
          updated_at: "1900-01-01T08:00:00.000Z",
          completion_language: "en",
          grade: null,
          tier: 2,
          eligible_for_ects: true,
          taken_over_at: null,
          registrations: [
            {
              organization_slug: "test",
              registration_date: "2026-10-01T00:00:00.000Z",
              created_at: expect.any(String),
              course_code: null,
            },
          ],
        },
      ])
    })

    it("accepts a course that handles its own completions", async () => {
      await delegateCourse(COURSE1_ID)
      await handleOwnCompletions(COURSE1_ID)

      const res = await getDelegatedCompletions(COURSE1_ID, 1)({})

      expect(res.status).toBe(200)
      expect(res.data).toEqual([
        expect.objectContaining({
          id: "30000000-0000-0000-0000-000000000102",
          course_id: COURSE1_ID,
        }),
      ])
    })

    it("returns an empty list for a user without completions", async () => {
      await delegateCourse(COURSE1_ID)

      const res = await getDelegatedCompletions(COURSE1_ID, 3)({})

      expect(res.data).toEqual([])
    })
  })

  describe("/api/delegated-courses", () => {
    let getDelegatedCourse: (courseId: string) => RequestGet

    beforeEach(async () => {
      await seed(ctx.prisma)
      const { get } = createRequestHelpers(ctx.port)
      getDelegatedCourse = (courseId) =>
        get(`/api/delegated-courses/${courseId}`, {
          Authorization: "Basic kissa",
        })
    })

    it("errors on no auth", async () => {
      await delegateCourse(COURSE1_ID)
      return getDelegatedCourse(COURSE1_ID)({ headers: {} })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on an organization other than the delegate", async () => {
      await delegateCourse(COURSE1_ID)
      return getDelegatedCourse(COURSE1_ID)({
        headers: { Authorization: "Basic koira" },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(403)
        })
    })

    it("errors on a course that is not delegated", async () => {
      return getDelegatedCourse(COURSE1_ID)({})
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(404)
        })
    })

    it("errors on a malformed course id", async () => {
      return getDelegatedCourse("course1")({})
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(400)
        })
    })

    it("returns the delegated handler course", async () => {
      await delegateCourse(COURSE1_ID)
      await ctx.prisma.course.update({
        where: { id: COURSE1_ID },
        data: { has_certificate: true },
      })

      const res = await getDelegatedCourse(COURSE1_ID)({})

      expect(res.status).toBe(200)
      expect(res.data).toEqual({
        id: COURSE1_ID,
        slug: "course1",
        name: "course1",
        has_certificate: true,
        link: "http:/link.fi.com",
        credit_registration_delegated_at: CUTOFF.toISOString(),
      })
    })

    it("returns a course that handles its own completions", async () => {
      await delegateCourse(COURSE1_ID)
      await handleOwnCompletions(COURSE1_ID)

      const res = await getDelegatedCourse(COURSE1_ID)({})

      expect(res.status).toBe(200)
      expect(res.data).toMatchObject({ id: COURSE1_ID })
    })
  })

  describe("/api/register-completions", () => {
    const defaultHeaders = {
      Authorization: "Basic kissa",
    }

    let postCompletions: RequestPost

    beforeEach(async () => {
      await seed(ctx.prisma)
      const { post } = createRequestHelpers(ctx.port)
      postCompletions = post("/api/register-completions", defaultHeaders)
    })

    it("errors on wrong authorization", async () => {
      return postCompletions({
        data: { foo: 1 },
        headers: { Authorization: "foo" },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on non-existent secret", async () => {
      return postCompletions({
        data: { foo: 1 },
        headers: { Authorization: "Basic ronsu" },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(401)
        })
    })

    it("errors on no completions", async () => {
      return postCompletions({ data: { foo: 1 } })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(400)
        })
    })

    it("errors on malformed completion", async () => {
      return postCompletions({
        data: {
          completions: [
            {
              foo: 1,
            },
          ],
        },
      })
        .then(() => fail())
        .catch(({ response }) => {
          expect(response.status).toBe(400)
        })
    })

    it("creates registered completions", async () => {
      const res = await postCompletions({
        data: {
          completions: [
            {
              completion_id: "30000000-0000-0000-0000-000000000102",
              student_number: "12345",
            },
            {
              completion_id: "30000000-0000-0000-0000-000000000103",
              student_number: "12345",
            },
          ],
        },
      })

      expect(res.status).toBe(200)

      const addedCompletions = await ctx.prisma.completionRegistered.findMany({
        where: {
          user_id: "20000000000000000000000000000102",
        },
      })

      expect({
        addedCompletions: orderBy(addedCompletions, "completion_id"),
      }).toMatchSnapshot({
        addedCompletions: [
          {
            id: expect.stringMatching(ID_REGEX),
            created_at: expect.any(Date),
            updated_at: expect.any(Date),
          },
          {
            id: expect.stringMatching(ID_REGEX),
            created_at: expect.any(Date),
            updated_at: expect.any(Date),
          },
        ],
      })
    })

    it("keeps every registration of a completion as history", async () => {
      const data = {
        completions: [
          {
            completion_id: "30000000-0000-0000-0000-000000000102",
            student_number: "12345",
          },
        ],
      }

      await postCompletions({ data })
      await postCompletions({ data })

      expect(
        await ctx.prisma.completionRegistered.count({
          where: { completion_id: "30000000-0000-0000-0000-000000000102" },
        }),
      ).toBe(2)
    })

    it("stores the course code and registers each code once per completion", async () => {
      const completion_id = "30000000-0000-0000-0000-000000000102"
      const post = (...course_codes: string[]) =>
        postCompletions({
          data: {
            completions: course_codes.map((course_code) => ({
              completion_id,
              student_number: "12345",
              course_code,
            })),
          },
        })

      // One batch inserts its entries concurrently, so the repeat races the first insert.
      await post("TKT210281", "TKT210281")
      await post("TKT210281")
      await post("TKT210282")

      const registrations = await ctx.prisma.completionRegistered.findMany({
        where: { completion_id },
        orderBy: { course_code: "asc" },
      })
      expect(registrations.map((r) => r.course_code)).toEqual([
        "TKT210281",
        "TKT210282",
      ])
    })
  })

  describe("/api/completions/:courseId/csv/token", () => {
    setupTMCWithDefaultFakeUsers()

    const ownedCourseId = "00000000000000000000000000000001"
    let getToken: RequestGet

    beforeEach(async () => {
      await seed(ctx.prisma)
      const { get } = createRequestHelpers(ctx.port)
      getToken = get(`/api/completions/${ownedCourseId}/csv/token`, {})
    })

    it("gives a token to the course owner", async () => {
      const res = await getToken({
        headers: FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
      })

      expect(res.data.token).toEqual(expect.any(String))
    })

    describe("when completions are handled by an unowned course", () => {
      beforeEach(async () => {
        await ctx.prisma.course.update({
          where: { id: ownedCourseId },
          data: {
            completions_handled_by: {
              connect: { id: "00000000000000000000000000000002" },
            },
          },
        })
      })

      it("refuses the course owner", async () => {
        return getToken({ headers: FAKE_NORMAL_USER_AUTHORIZATION_HEADERS })
          .then(() => fail())
          .catch(({ response }) => {
            expect(response.status).toBe(401)
          })
      })

      it("gives a token to an admin", async () => {
        const res = await getToken({
          headers: FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
        })

        expect(res.data.token).toEqual(expect.any(String))
      })
    })
  })

  describe("/api/completions/:courseId/csv", () => {
    const courseId = "00000000000000000000000000000002"

    beforeEach(async () => {
      await seed(ctx.prisma)
    })

    it("escapes cells that spreadsheets would read as formulas", async () => {
      await ctx.prisma.user.update({
        where: { id: "20000000000000000000000000000102" },
        data: { first_name: "=HYPERLINK(1)", last_name: "-1+1" },
      })
      const token = jwt.sign({ courseId }, process.env.JWT_SECRET!)
      const { get } = createRequestHelpers(ctx.port)

      const res = await get(
        `/api/completions/${courseId}/csv?token=${token}`,
        {},
      )({})

      expect(res.data).toContain("'=HYPERLINK(1),'-1+1")
    })
  })
})
