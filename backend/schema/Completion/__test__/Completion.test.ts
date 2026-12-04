import { gql } from "graphql-request"

import {
  FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
  FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
  getTestContext,
  grantOwnership,
  setupTMCWithDefaultFakeUsers,
} from "../../../tests"
import { seed } from "../../../tests/data"

const recheckMutation = gql`
  mutation RecheckCompletions($course_id: ID, $slug: String) {
    recheckCompletions(course_id: $course_id, slug: $slug)
  }
`

const createRegistrationAttemptDateMutation = gql`
  mutation CreateRegistrationAttemptDate(
    $id: ID!
    $completion_registration_attempt_date: DateTime!
  ) {
    createRegistrationAttemptDate(
      id: $id
      completion_registration_attempt_date: $completion_registration_attempt_date
    ) {
      id
      completion_registration_attempt_date
    }
  }
`

const setCreditRegistrationJustificationMutation = gql`
  mutation SetCreditRegistrationJustification(
    $id: ID!
    $justification: String!
    $identification_answer: String
  ) {
    setCreditRegistrationJustification(
      id: $id
      justification: $justification
      identification_answer: $identification_answer
    ) {
      id
      credit_registration_justification
      credit_registration_identification_answer
    }
  }
`

const completionsQuery = gql`
  query Completions($course: String!) {
    completions(course: $course) {
      id
    }
    completionsPaginated(course: $course, first: 50) {
      edges {
        node {
          id
        }
      }
    }
  }
`

const OWN_COMPLETION_ID = "30000000-0000-0000-0000-000000000102"
const OTHER_USER_COMPLETION_ID = "12400000-0000-0000-0000-000000000001"

const ctx = getTestContext()

describe("Completion", () => {
  beforeEach(async () => {
    await seed(ctx.prisma)
  })
  describe("queries", () => {
    setupTMCWithDefaultFakeUsers()

    describe("completions on a delegated course", () => {
      const EARLY_COMPLETION_ID = "30000000-0000-0000-0000-000000000201"

      beforeEach(async () => {
        const cutoff = new Date("1900-01-01T08:00:00.000Z")
        await ctx.prisma.course.update({
          where: { id: "00000000000000000000000000000002" },
          data: { credit_registration_delegated_at: cutoff },
        })
        await ctx.prisma.completion.create({
          data: {
            id: EARLY_COMPLETION_ID,
            course: { connect: { id: "00000000000000000000000000000002" } },
            user: { connect: { id: "20000000000000000000000000000104" } },
            email: "third@organization.fi",
            completion_date: null,
            created_at: new Date("1899-12-31T00:00:00.000Z"),
          },
        })
      })

      const ids = (res: any) => ({
        completions: res.completions.map((c: any) => c.id).sort(),
        completionsPaginated: res.completionsPaginated.edges
          .map((e: any) => e.node.id)
          .sort(),
      })

      it("hides completions on or after the cutoff from organizations", async () => {
        const res = await ctx.client.request<any>(
          completionsQuery,
          { course: "course1" },
          { Authorization: "Basic kissa" },
        )

        expect(ids(res)).toEqual({
          completions: [EARLY_COMPLETION_ID],
          completionsPaginated: [EARLY_COMPLETION_ID],
        })
      })

      it("hides taken-over completions from organizations", async () => {
        await ctx.prisma.completion.update({
          where: { id: EARLY_COMPLETION_ID },
          data: { taken_over_at: new Date(Date.now() - 1000) },
        })

        const res = await ctx.client.request<any>(
          completionsQuery,
          { course: "course1" },
          { Authorization: "Basic kissa" },
        )

        expect(ids(res)).toEqual({ completions: [], completionsPaginated: [] })
      })

      it("shows every completion to admins", async () => {
        const res = await ctx.client.request<any>(
          completionsQuery,
          { course: "course1" },
          FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
        )

        expect(ids(res).completions.length).toBeGreaterThan(1)
        expect(ids(res).completions).toContain(EARLY_COMPLETION_ID)
        expect(ids(res).completionsPaginated).toEqual(ids(res).completions)
      })
    })

    describe("as a course owner", () => {
      it("lists their course's completions", async () => {
        const res = await ctx.client.request<any>(
          completionsQuery,
          { course: "course2" },
          FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
        )

        expect(res.completions.length).toBeGreaterThan(0)
        expect(res.completionsPaginated.edges).toHaveLength(
          res.completions.length,
        )
      })

      it("refuses another course's completions", async () => {
        await expect(
          ctx.client.request(
            completionsQuery,
            { course: "course1" },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          ),
        ).rejects.toThrow(/Not authorized/)
      })

      it("refuses completions handled by a course they don't own", async () => {
        await grantOwnership(ctx.prisma, "00000000000000000000000000000667")

        await expect(
          ctx.client.request(
            completionsQuery,
            { course: "handled" },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          ),
        ).rejects.toThrow(/Not authorized/)
      })

      it("lists completions handled by a course they own", async () => {
        await grantOwnership(ctx.prisma, "00000000000000000000000000000666")

        const res = await ctx.client.request<any>(
          completionsQuery,
          { course: "handled" },
          FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
        )

        const handlerCompletionIds = ["30000000-0000-0000-0000-000000000107"]
        expect(res.completions.map((c: any) => c.id)).toEqual(
          handlerCompletionIds,
        )
        expect(
          res.completionsPaginated.edges.map((e: any) => e.node.id),
        ).toEqual(handlerCompletionIds)
      })
    })
  })

  describe("mutations", () => {
    setupTMCWithDefaultFakeUsers()

    describe("recheckCompletions", () => {
      describe("normal user", () => {
        it("errors", async () => {
          return ctx.client
            .request(
              recheckMutation,
              {
                slug: "course1",
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
            })
        })
      })
      describe("admin", () => {
        it("errors on no course_id nor slug", async () => {
          return ctx.client
            .request(recheckMutation, {}, FAKE_ADMIN_USER_AUTHORIZATION_HEADERS)
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain("must provide")
            })
        })

        it("errors on non-existent course", async () => {
          return ctx.client
            .request(
              recheckMutation,
              { slug: "bogus" },
              FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain("course not found")
            })
        })

        it("checks completions, creating new where necessary", async () => {
          const progressUpdateSpy = jest.spyOn(
            ctx.prisma.userCourseProgress,
            "update",
          )
          const completionCreateSpy = jest.spyOn(
            ctx.prisma.completion,
            "create",
          )

          const res = await ctx.client.request<any>(
            recheckMutation,
            {
              course_id: "00000000000000000000000000000002",
            },
            FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
          )

          expect(res.recheckCompletions).toEqual("1 users rechecked")
          expect(progressUpdateSpy).toHaveBeenCalledTimes(1)
          expect(completionCreateSpy).toHaveBeenCalledTimes(1)

          const userCompletions = await ctx.prisma.completion.findMany({
            where: {
              user_id: "20000000000000000000000000000104",
            },
          })

          expect(userCompletions.length).toBe(1)
          expect(userCompletions[0].course_id).toEqual(
            "00000000-0000-0000-0000-000000000002",
          )
          progressUpdateSpy.mockClear()
        })
      })
    })

    describe("createRegistrationAttemptDate", () => {
      describe("user", () => {
        it("errors on creating attempt date on completion not owned", async () => {
          return ctx.client
            .request(
              createRegistrationAttemptDateMutation,
              {
                id: "12400000-0000-0000-0000-000000000001",
                completion_registration_attempt_date: new Date(),
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain(
                "completion not found or not authorized to edit",
              )
            })
        })

        it("can create attempt date on own completion", async () => {
          const before = await ctx.prisma.completion.findFirst({
            where: {
              id: "30000000-0000-0000-0000-000000000102",
            },
          })

          const res = await ctx.client.request<any>(
            createRegistrationAttemptDateMutation,
            {
              id: "30000000-0000-0000-0000-000000000102",
              completion_registration_attempt_date: new Date(
                "2021-01-01T10:00:00.00+02:00",
              ),
            },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          )

          expect(
            res.createRegistrationAttemptDate
              .completion_registration_attempt_date,
          ).toEqual("2021-01-01T08:00:00.000Z")

          const after = await ctx.prisma.completion.findFirst({
            where: {
              id: "30000000-0000-0000-0000-000000000102",
            },
          })

          expect(before).not.toEqual(after)
          expect(after?.completion_registration_attempt_date).toEqual(
            new Date("2021-01-01T08:00:00.000Z"),
          )
        })

        it("won't change existing attempt date", async () => {
          const before = await ctx.prisma.completion.findFirst({
            where: {
              id: "30000000-0000-0000-0000-000000000103",
            },
          })

          const res = await ctx.client.request<any>(
            createRegistrationAttemptDateMutation,
            {
              id: "30000000-0000-0000-0000-000000000103",
              completion_registration_attempt_date: new Date(
                "2022-02-01T10:00:00.00+02:00",
              ),
            },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          )

          expect(
            res.createRegistrationAttemptDate
              .completion_registration_attempt_date,
          ).toEqual(before?.completion_registration_attempt_date?.toISOString())

          const after = await ctx.prisma.completion.findFirst({
            where: {
              id: "30000000-0000-0000-0000-000000000103",
            },
          })

          expect(before).toEqual(after)
        })
      })

      describe("admin", () => {
        it("can create attempt date on other completions", async () => {
          const before = await ctx.prisma.completion.findFirst({
            where: {
              id: "30000000-0000-0000-0000-000000000102",
            },
          })

          const res = await ctx.client.request<any>(
            createRegistrationAttemptDateMutation,
            {
              id: "30000000-0000-0000-0000-000000000102",
              completion_registration_attempt_date: new Date(
                "2021-01-01T10:00:00.00+02:00",
              ),
            },
            FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
          )

          expect(
            res.createRegistrationAttemptDate
              .completion_registration_attempt_date,
          ).toEqual("2021-01-01T08:00:00.000Z")

          const after = await ctx.prisma.completion.findFirst({
            where: {
              id: "30000000-0000-0000-0000-000000000102",
            },
          })

          expect(before).not.toEqual(after)
          expect(after?.completion_registration_attempt_date).toEqual(
            new Date("2021-01-01T08:00:00.000Z"),
          )
        })
      })
    })

    describe("setCreditRegistrationJustification", () => {
      describe("user", () => {
        it("errors on completion not owned", async () => {
          return ctx.client
            .request(
              setCreditRegistrationJustificationMutation,
              {
                id: OTHER_USER_COMPLETION_ID,
                justification: "I need the credits",
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain(
                "completion not found or not authorized to edit",
              )
            })
        })

        it("saves justification and identification answer on own completion", async () => {
          const res = await ctx.client.request<any>(
            setCreditRegistrationJustificationMutation,
            {
              id: OWN_COMPLETION_ID,
              justification: "  My employer requires registry credits  ",
              identification_answer: "none",
            },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          )

          expect(res.setCreditRegistrationJustification).toMatchObject({
            id: OWN_COMPLETION_ID,
            credit_registration_justification:
              "My employer requires registry credits",
            credit_registration_identification_answer: "none",
          })

          const after = await ctx.prisma.completion.findFirst({
            where: { id: OWN_COMPLETION_ID },
          })

          expect(after?.credit_registration_justification).toEqual(
            "My employer requires registry credits",
          )
          expect(after?.credit_registration_identification_answer).toEqual(
            "none",
          )
        })

        it("replaces an existing justification", async () => {
          await ctx.client.request<any>(
            setCreditRegistrationJustificationMutation,
            {
              id: OWN_COMPLETION_ID,
              justification: "first",
              identification_answer: "none",
            },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          )

          const res = await ctx.client.request<any>(
            setCreditRegistrationJustificationMutation,
            {
              id: OWN_COMPLETION_ID,
              justification: "second",
            },
            FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
          )

          expect(res.setCreditRegistrationJustification).toMatchObject({
            credit_registration_justification: "second",
            credit_registration_identification_answer: null,
          })
        })

        it("errors on blank justification", async () => {
          return ctx.client
            .request(
              setCreditRegistrationJustificationMutation,
              {
                id: OWN_COMPLETION_ID,
                justification: "   ",
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain(
                "justification must not be empty",
              )
            })
        })

        it("errors on over-long justification", async () => {
          return ctx.client
            .request(
              setCreditRegistrationJustificationMutation,
              {
                id: OWN_COMPLETION_ID,
                justification: "a".repeat(4001),
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain(
                "justification must be at most 4000 characters",
              )
            })
        })

        it("errors on unknown identification answer", async () => {
          return ctx.client
            .request(
              setCreditRegistrationJustificationMutation,
              {
                id: OWN_COMPLETION_ID,
                justification: "I need the credits",
                identification_answer: "bogus",
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain(
                "identification_answer must be one of",
              )
            })
        })

        it("errors on empty identification answer", async () => {
          return ctx.client
            .request(
              setCreditRegistrationJustificationMutation,
              {
                id: OWN_COMPLETION_ID,
                justification: "I need the credits",
                identification_answer: "",
              },
              FAKE_NORMAL_USER_AUTHORIZATION_HEADERS,
            )
            .then(() => fail())
            .catch(({ response }) => {
              expect(response.errors.length).toBe(1)
              expect(response.errors[0].message).toContain(
                "identification_answer must be one of",
              )
            })
        })
      })

      describe("admin", () => {
        it("can save justification on other completions", async () => {
          const res = await ctx.client.request<any>(
            setCreditRegistrationJustificationMutation,
            {
              id: OTHER_USER_COMPLETION_ID,
              justification: "written by an admin",
              identification_answer: "eidas",
            },
            FAKE_ADMIN_USER_AUTHORIZATION_HEADERS,
          )

          expect(res.setCreditRegistrationJustification).toMatchObject({
            id: OTHER_USER_COMPLETION_ID,
            credit_registration_justification: "written by an admin",
            credit_registration_identification_answer: "eidas",
          })
        })
      })
    })
  })
})
