import { randomUUID } from "crypto"

import { chunk, difference, groupBy } from "lodash"
import { arg, extendType, idArg, intArg, list, nonNull, stringArg } from "nexus"

import {
  isAdmin,
  isAdminOrCourseOwner,
  isUser,
  or,
  Role,
} from "../../accessControl"
import { generateUserCourseProgress } from "../../bin/kafkaConsumer/common/userCourseProgress/generateUserCourseProgress"
import { Completion, User } from "../../generated/prisma"
import { GraphQLUserInputError } from "../../lib/errors"
import { isDefined } from "../../util"
import { ConflictError } from "../common"

async function authorizeByCourseIdentifier(
  root: any,
  args: {
    course_id?: string | null
    course_slug?: string | null
    slug?: string | null
  },
  ctx: any,
  info: any,
) {
  // If user is admin, they're authorized regardless of course existence
  if (isAdmin(root, args, ctx, info)) {
    return true
  }

  // For non-admins, check course ownership
  const courseId = args.course_id
  const courseSlug = args.course_slug ?? args.slug

  const course = await ctx.prisma.course.findUniqueOrAlias({
    where: {
      id: courseId ?? undefined,
      slug: courseSlug ?? undefined,
    },
    select: { id: true },
  })

  if (!course) {
    return false
  }

  return await isAdminOrCourseOwner(course.id)(root, args, ctx, info)
}

const MAX_JUSTIFICATION_LENGTH = 4000

// Kept in sync by hand with the Q3 answers in
// frontend/components/RegisterCompletion/OpenUniversityDetour.tsx.
const IDENTIFICATION_ANSWERS: readonly string[] = [
  "eidas",
  "other_suomi_fi",
  "none",
]

export const CompletionMutations = extendType({
  type: "Mutation",
  definition(t) {
    t.field("addCompletion", {
      type: "Completion",
      args: {
        user_upstream_id: intArg(),
        email: stringArg(),
        student_number: stringArg(),
        user: nonNull(idArg()),
        course: nonNull(idArg()),
        completion_language: stringArg(),
        tier: intArg(),
      },
      authorize: async (root, args, ctx, info) => {
        return await isAdminOrCourseOwner(args.course)(root, args, ctx, info)
      },
      resolve: (_, args, ctx) => {
        const {
          user_upstream_id,
          email,
          student_number,
          user,
          course,
          completion_language,
          tier,
        } = args

        return ctx.prisma.completion.create({
          data: {
            course: { connect: { id: course } },
            user: { connect: { id: user } },
            email: email ?? "",
            student_number,
            completion_language,
            user_upstream_id,
            tier,
          },
        })
      },
    })

    t.list.nonNull.field("addManualCompletion", {
      type: "Completion",
      args: {
        completions: list(nonNull(arg({ type: "ManualCompletionArg" }))),
        course_id: idArg(),
        course_slug: stringArg(),
      },
      validate: (_, { course_id, course_slug, completions }) => {
        const invalidUserIds = (completions ?? [])
          .map((c) => c?.user_id)
          .filter((id) => id !== undefined && !/^\d+$/.test(id.trim()))
        if (invalidUserIds.length > 0) {
          throw new GraphQLUserInputError(
            `user_id must be an integer (TMC user id), got: ${invalidUserIds.join(
              ", ",
            )}`,
            ["completions"],
          )
        }
        if (!course_id && !course_slug) {
          throw new GraphQLUserInputError(
            "must provide course_id or course_slug",
            ["course_id", "course_slug"],
          )
        }
        if (course_id && course_slug) {
          throw new GraphQLUserInputError(
            "must provide exactly one of course_id or course_slug",
            ["course_id", "course_slug"],
          )
        }
      },
      authorize: authorizeByCourseIdentifier,
      resolve: async (_, args, ctx) => {
        const { course_id, course_slug } = args

        const course = await ctx.prisma.course.findUnique({
          where: { id: course_id ?? undefined, slug: course_slug ?? undefined },
        })

        if (!course) {
          throw new GraphQLUserInputError("course not found", [
            "course_id",
            "course_slug",
          ])
        }
        const completions = (args.completions ?? []).filter(isDefined)

        const foundUsers = await ctx.knex
          .select<
            Array<
              Pick<
                User,
                | "id"
                | "email"
                | "upstream_id"
                | "student_number"
                | "real_student_number"
              >
            >
          >([
            "id",
            "email",
            "upstream_id",
            "student_number",
            "real_student_number",
          ])
          .from("user")
          .whereIn(
            "upstream_id",
            completions.map((o) => o.user_id),
          )
        if (foundUsers.length !== completions.length) {
          throw new ConflictError("All users were not found")
        }

        const databaseUsersByUpstreamId = groupBy(foundUsers, "upstream_id")

        const newCompletions: Completion[] = completions.map((o) => {
          const databaseUser = databaseUsersByUpstreamId[o.user_id][0]

          // TODO: add completion_language to manual completion parameter or get it from ucs?
          return {
            id: randomUUID(),
            created_at: new Date(),
            updated_at: new Date(),
            user_upstream_id: o.user_id ? parseInt(o.user_id) : null,
            email: databaseUser.email ?? "",
            student_number:
              databaseUser.real_student_number || databaseUser.student_number,
            completion_language: null,
            course_id: course.completions_handled_by_id ?? course.id,
            user_id: databaseUser.id ?? null,
            grade: o.grade ?? null,
            completion_date: o.completion_date ?? null,
            certificate_id: null,
            eligible_for_ects: true,
            tier: o.tier ?? null,
            completion_registration_attempt_date: null,
            credit_registration_justification: null,
            credit_registration_identification_answer: null,
            taken_over_at: null,
          }
        })

        const newEmailDeliveries = completions.map((o) => {
          const databaseUser = databaseUsersByUpstreamId[o.user_id][0]
          return {
            id: randomUUID(),
            created_at: new Date(),
            updated_at: new Date(),
            user_id: databaseUser.id,
            email_template_id: course.completion_email_id,
            sent: false,
            error: false,
          }
        })

        const res = await ctx.knex.transaction(async (trx) => {
          const inserted = await trx
            .batchInsert("completion", newCompletions)
            .returning("*")

          if (course.completion_email_id) {
            await trx.batchInsert("email_delivery", newEmailDeliveries)
          }

          return inserted
        })

        return res
      },
    })

    t.field("recheckCompletions", {
      type: "String",
      args: {
        course_id: idArg(),
        slug: stringArg(),
      },
      validate: (_, { course_id, slug }) => {
        if (!course_id && !slug) {
          throw new GraphQLUserInputError("must provide course_id or slug", [
            "course_id",
            "slug",
          ])
        }
        if (course_id && slug) {
          throw new GraphQLUserInputError(
            "must provide exactly one of course_id or slug",
            ["course_id", "slug"],
          )
        }
      },
      authorize: authorizeByCourseIdentifier,
      resolve: async (_, { course_id: id, slug }, ctx) => {
        const course = await ctx.prisma.course.findUniqueOrAlias({
          where: {
            id: id ?? undefined,
            slug: slug ?? undefined,
          },
        })

        if (!course) {
          throw new GraphQLUserInputError("course not found", [
            "course_id",
            "slug",
          ])
        }

        // find users on course with points
        const progresses = await ctx.prisma.course
          .findUnique({
            where: {
              id: course.id,
            },
          })
          .user_course_progresses({
            where: {
              n_points: { gt: 0 },
            },
            distinct: ["user_id", "course_id"],
            orderBy: { created_at: "asc" },
          })

        const progressByUser = groupBy(progresses, "user_id")
        const userIds = Object.keys(progressByUser)
          .filter(isDefined)
          .filter((key) => key !== "null")

        // find users with completions
        const completions =
          (await ctx.prisma.course
            .findUnique({
              where: {
                id: course.completions_handled_by_id ?? course.id,
              },
            })
            .completions({
              where: {
                user_id: { in: userIds },
              },
              distinct: ["user_id", "course_id"],
              orderBy: { created_at: "asc" },
            })) ?? []

        // filter users without completions
        const userIdsWithoutCompletions = difference(
          userIds,
          completions.map((c) => c.user_id),
        ).filter(isDefined)

        const users = await ctx.prisma.user.findMany({
          where: {
            id: { in: userIdsWithoutCompletions },
          },
        })

        const queue = chunk(users, 50)
        let processed = 0

        for (const userChunk of queue) {
          try {
            const promises = userChunk.map((user) =>
              generateUserCourseProgress({
                user,
                course,
                userCourseProgress: progressByUser[user.id][0],
                context: ctx,
              }),
            )
            await Promise.all(promises)
            processed += userChunk.length
            ctx.logger.info(`${processed} users processed`)
          } catch (e: unknown) {
            const message = e instanceof Error ? `${e.message}, ${e.stack}` : e
            ctx.logger.error(`error processing after ${processed}: ${message}`)

            return `error processing after ${processed}: ${message}`
          }
        }

        return `${users.length} users rechecked`
      },
    })

    t.field("createRegistrationAttemptDate", {
      type: "Completion",
      args: {
        id: nonNull(idArg()),
        completion_registration_attempt_date: nonNull(
          arg({ type: "DateTime" }),
        ),
      },
      authorize: or(isUser, isAdmin),
      resolve: async (_, { id, completion_registration_attempt_date }, ctx) => {
        const existing = await ctx.prisma.completion.findFirst({
          where: {
            id,
            ...(ctx.role !== Role.ADMIN ? { user_id: ctx.user?.id } : {}),
          },
        })

        if (!existing) {
          throw new Error("completion not found or not authorized to edit")
        }

        if (existing?.completion_registration_attempt_date) {
          return existing
        }

        return ctx.prisma.completion.update({
          where: {
            id,
          },
          data: {
            completion_registration_attempt_date,
          },
        })
      },
    })

    t.field("setCreditRegistrationJustification", {
      type: "Completion",
      args: {
        id: nonNull(idArg()),
        justification: nonNull(stringArg()),
        identification_answer: stringArg(),
      },
      validate: (_, { justification, identification_answer }) => {
        if (!justification.trim()) {
          throw new GraphQLUserInputError(
            "justification must not be empty",
            "justification",
          )
        }
        if (justification.length > MAX_JUSTIFICATION_LENGTH) {
          throw new GraphQLUserInputError(
            `justification must be at most ${MAX_JUSTIFICATION_LENGTH} characters`,
            "justification",
          )
        }
        if (
          identification_answer != null &&
          !IDENTIFICATION_ANSWERS.includes(identification_answer)
        ) {
          throw new GraphQLUserInputError(
            `identification_answer must be one of ${IDENTIFICATION_ANSWERS.join(
              ", ",
            )}`,
            "identification_answer",
          )
        }
      },
      authorize: or(isUser, isAdmin),
      resolve: async (_, { id, justification, identification_answer }, ctx) => {
        const existing = await ctx.prisma.completion.findFirst({
          where: {
            id,
            ...(ctx.role !== Role.ADMIN ? { user_id: ctx.user?.id } : {}),
          },
        })

        if (!existing) {
          throw new Error("completion not found or not authorized to edit")
        }

        return ctx.prisma.completion.update({
          where: {
            id,
          },
          data: {
            credit_registration_justification: justification.trim(),
            credit_registration_identification_answer:
              identification_answer ?? null,
          },
        })
      },
    })
  },
})
