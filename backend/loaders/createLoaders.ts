import { ExtendedPrismaClient } from "../prisma"
import { createCreditRegistrationStatusLoader } from "../services/creditRegistrationStatuses"
import { createCompletionLinkLoader } from "./completionLinkLoader"
import { createCompletionRegistrationsLoader } from "./completionRegistrationsLoader"
import { createCourseLoader } from "./courseLoader"
import { createCourseSponsorsLoader } from "./courseSponsorsLoader"
import { createCourseTagsLoader } from "./courseTagsLoader"
import { createExerciseProgressLoader } from "./exerciseProgressLoader"
import { createExercisesByCustomIdLoader } from "./exercisesByCustomIdLoader"
import { createSponsorImagesLoader } from "./sponsorImagesLoader"
import { createSponsorTranslationsLoader } from "./sponsorTranslationsLoader"
import { createTagTranslationLoader } from "./tagTranslationLoader"
import { createTagTypesLoader } from "./tagTypesLoader"
import { createUserCourseProgressExtraLoader } from "./userCourseProgressExtraLoader"
import { createUserCourseProgressLoader } from "./userCourseProgressLoader"
import { createUserCourseServiceProgressesLoader } from "./userCourseServiceProgressesLoader"

export function createLoaders(prisma: ExtendedPrismaClient) {
  return {
    courseTags: createCourseTagsLoader(prisma),
    courseSponsors: createCourseSponsorsLoader(prisma),
    sponsorTranslations: createSponsorTranslationsLoader(prisma),
    sponsorImages: createSponsorImagesLoader(prisma),
    tagTranslation: createTagTranslationLoader(prisma),
    tagTypes: createTagTypesLoader(prisma),
    completionLink: createCompletionLinkLoader(prisma),
    userCourseProgress: createUserCourseProgressLoader(prisma),
    userCourseProgressExtra: createUserCourseProgressExtraLoader(prisma),
    exerciseProgress: createExerciseProgressLoader(prisma),
    exercisesByCustomId: createExercisesByCustomIdLoader(prisma),
    userCourseServiceProgresses:
      createUserCourseServiceProgressesLoader(prisma),
    course: createCourseLoader(prisma),
    completionRegistrations: createCompletionRegistrationsLoader(prisma),
    creditRegistrationStatus: createCreditRegistrationStatusLoader(),
  }
}
