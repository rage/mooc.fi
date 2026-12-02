import { booleanArg, objectType } from "nexus"

import { isAdmin } from "../../accessControl"
import { COURSES_BASE_URL } from "../../config"
import { BAIParentCourse, BAITierCourses } from "../../config/courseConfig"
import { UserCourseProgress } from "../../generated/prisma"
import { GraphQLForbiddenError } from "../../lib/errors"
import {
  checkCertificate,
  checkCertificateForUser,
  getCachedCertificateAvailability,
} from "../../services/certificates"
import { isCompletedBeforeCutoff } from "../../util/completedBeforeCutoff"

const registrationUrl = (creditRegistrationId: string | null) =>
  creditRegistrationId
    ? new URL(
        `/manage/credit-registration/registrations/${creditRegistrationId}`,
        COURSES_BASE_URL,
      ).href
    : null

const normalizeCourseCode = (code: string) => code.trim().toLowerCase()

export const Completion = objectType({
  name: "Completion",
  definition(t) {
    t.model.id()
    t.model.created_at()
    t.model.updated_at()
    t.model.completion_language()
    t.model.email()
    t.model.student_number()
    t.model.user_id()
    t.model.user_upstream_id()
    t.model.completions_registered()
    t.model.course_id()
    t.model.grade()
    t.model.certificate_id()
    t.model.eligible_for_ects()
    t.model.course()
    t.model.completion_date()
    t.model.tier()
    t.model.completion_registration_attempt_date()
    t.model.credit_registration_justification()
    t.model.credit_registration_identification_answer()

    t.field("user", {
      type: "User",
      resolve: async (parent, _, ctx) => {
        if (ctx.disableRelations) {
          throw new GraphQLForbiddenError(
            "Cannot query relations when asking for more than 50 objects",
          )
        }
        const user = await ctx.prisma.completion
          .findUnique({ where: { id: parent.id } })
          .user()

        return user
      },
    })

    t.field("completion_link", {
      type: "String",
      resolve: async ({ course_id, completion_language }, _, ctx) => {
        if (!course_id) {
          return null
        }
        return await ctx.loaders.completionLink.load({
          courseId: course_id,
          language: completion_language ?? null,
        })
      },
    })

    t.nonNull.field("registered", {
      type: "Boolean",
      resolve: async (parent, _, ctx) => {
        const registered = await ctx.prisma.completion
          .findUnique({
            where: { id: parent.id },
          })
          .completions_registered()

        return (registered ?? []).length > 0
      },
    })

    t.nonNull.field("project_completion", {
      type: "Boolean",
      resolve: async (parent, _, ctx) => {
        if (!parent.course_id || !parent.user_id) {
          return false
        }

        if (
          !BAITierCourses.includes(parent.course_id) &&
          parent.course_id !== BAIParentCourse
        ) {
          // we're not a BAI course, no use looking
          return false
        }

        const progresses = await ctx.prisma.user
          .findUnique({
            where: { id: parent.user_id },
          })
          .user_course_progresses({
            where: {
              course_id: { in: [BAIParentCourse, ...BAITierCourses] },
            },
            distinct: ["user_id", "course_id"],
            orderBy: { created_at: "asc" },
          })

        return (
          progresses?.some(
            (p: UserCourseProgress) => (p?.extra as any)?.projectCompletion,
          ) ?? false
        )
      },
    })

    t.field("certificate_availability", {
      type: "CertificateAvailability",
      description:
        "Null when the course has no certificate. Cached for a few minutes unless `fresh`.",
      args: {
        fresh: booleanArg({ default: false }),
      },
      resolve: async ({ course_id, user_upstream_id }, { fresh }, ctx) => {
        if (!course_id) {
          return null
        }

        const course = await ctx.prisma.course.findUnique({
          where: { id: course_id },
        })

        if (!course) {
          return null
        }

        if (!course.has_certificate) {
          return null
        }
        const accessToken =
          ctx.req?.headers?.authorization?.replace("Bearer ", "") ?? ""

        let certificate_availability
        if (user_upstream_id !== ctx.user?.upstream_id) {
          if (!ctx.user?.administrator) {
            throw new GraphQLForbiddenError(
              "Cannot query other users' certificates",
            )
          }

          if (!user_upstream_id) {
            return null
          }

          certificate_availability = await getCachedCertificateAvailability(
            `${course.slug}-${user_upstream_id}`,
            () =>
              checkCertificateForUser(
                course.slug,
                user_upstream_id,
                accessToken,
              ),
            ctx.logger,
            { fresh: fresh ?? false },
          )
        } else {
          certificate_availability = await getCachedCertificateAvailability(
            `${course.slug}-${ctx.user?.upstream_id}`,
            () => checkCertificate(course.slug, accessToken),
            ctx.logger,
            { fresh: fresh ?? false },
          )
        }

        return certificate_availability
          ? { ...certificate_availability, service_unavailable: false }
          : { service_unavailable: true }
      },
    })

    t.field("credit_registration_status", {
      type: "CreditRegistrationStatus",
      description:
        "Admins only. Asks courses.mooc.fi; null when it could not be asked or does not register this completion: not eligible, dated before the course's cutoff, or a course without one.",
      authorize: isAdmin,
      resolve: async (completion, _, ctx) => {
        if (ctx.disableRelations) {
          throw new GraphQLForbiddenError(
            "Cannot query credit registration status when asking for more than 50 objects",
          )
        }
        if (!completion.eligible_for_ects || !completion.course_id) {
          return null
        }
        const course = await ctx.prisma.course.findUnique({
          where: { id: completion.course_id },
        })
        const cutoff = course?.credit_registration_delegated_at
        if (!cutoff || isCompletedBeforeCutoff(completion, cutoff)) {
          return null
        }

        const registrations =
          (await ctx.prisma.completion
            .findUnique({ where: { id: completion.id } })
            .completions_registered()) ?? []
        // Registered without a code means registered as a whole, so courses.mooc.fi has nothing to add.
        if (registrations.some((registration) => !registration.course_code)) {
          return { started: false, opened_at: null, codes: [] }
        }

        let status
        try {
          status = await ctx.loaders.creditRegistrationStatus.load(
            completion.id,
          )
        } catch {
          return null
        }
        if (!status) {
          return { started: false, opened_at: null, codes: [] }
        }

        const registeredCodes = new Set(
          registrations.map((registration) =>
            normalizeCourseCode(registration.course_code!),
          ),
        )
        return {
          started: true,
          opened_at: status.opened_at,
          codes: status.codes
            .filter(
              (code) =>
                !registeredCodes.has(normalizeCourseCode(code.course_code)),
            )
            .map((code) => ({
              course_code: code.course_code,
              step: code.step,
              waits_for_course_code: code.waits_for_course_code,
              url: registrationUrl(code.credit_registration_id),
            })),
        }
      },
    })
  },
})
