import { IncomingMessage } from "http"

import DataLoader from "dataloader"
import { Knex } from "knex"
import type { Logger } from "winston"

import { Role } from "./accessControl"
import { UserInfo } from "./domain/UserInfo"
import {
  CompletionRegistered,
  Course,
  Exercise,
  Organization,
  Prisma,
  SponsorImage,
  SponsorTranslation,
  TagTranslation,
  TagType,
  User,
  UserCourseProgress,
  UserCourseServiceProgress,
} from "./generated/prisma"
import { CompletionLinkKey } from "./loaders/completionLinkLoader"
import {
  CourseSponsorsKey,
  LoadedCourseSponsor,
} from "./loaders/courseSponsorsLoader"
import { CourseTagsKey, LoadedCourseTag } from "./loaders/courseTagsLoader"
import {
  ExerciseProgressKey,
  ExerciseProgressRow,
} from "./loaders/exerciseProgressLoader"
import { SponsorImagesKey } from "./loaders/sponsorImagesLoader"
import { SponsorTranslationsKey } from "./loaders/sponsorTranslationsLoader"
import { TagTranslationKey } from "./loaders/tagTranslationLoader"
import { TagTypesKey } from "./loaders/tagTypesLoader"
import { UserCourseProgressKey } from "./loaders/userCourseProgressLoader"
import { UserCourseServiceProgressesKey } from "./loaders/userCourseServiceProgressesLoader"
import { ExtendedPrismaClient } from "./prisma"
import { CoursesCompletionStatus } from "./services/creditRegistrationStatuses"
import TmcClient from "./services/tmc"

export interface BaseContext {
  prisma: ExtendedPrismaClient
  logger: Logger
  knex: Knex
}

export interface Context extends BaseContext {
  user?: User
  organization?: Organization
  disableRelations: boolean
  role?: Role
  userDetails?: UserInfo
  /** TMC could not be asked about the bearer, so a missing `user` does not mean signed out. */
  isUserLookupUnavailable?: boolean
  tmcClient: TmcClient
  locale?: string
  req: IncomingMessage
  connectionParams?: Record<string, any>
  loaders: {
    courseTags: DataLoader<CourseTagsKey, LoadedCourseTag[], string>
    courseSponsors: DataLoader<CourseSponsorsKey, LoadedCourseSponsor[], string>
    sponsorTranslations: DataLoader<
      SponsorTranslationsKey,
      SponsorTranslation[],
      string
    >
    sponsorImages: DataLoader<SponsorImagesKey, SponsorImage[], string>
    tagTranslation: DataLoader<TagTranslationKey, TagTranslation | null, string>
    tagTypes: DataLoader<TagTypesKey, TagType[], string>
    completionLink: DataLoader<CompletionLinkKey, string | null, string>
    userCourseProgress: DataLoader<
      UserCourseProgressKey,
      UserCourseProgress | null,
      string
    >
    userCourseProgressExtra: DataLoader<string, Prisma.JsonValue | null>
    exerciseProgress: DataLoader<
      ExerciseProgressKey,
      ExerciseProgressRow[],
      string
    >
    exercisesByCustomId: DataLoader<string, Exercise | null>
    userCourseServiceProgresses: DataLoader<
      UserCourseServiceProgressesKey,
      UserCourseServiceProgress[],
      string
    >
    course: DataLoader<string, Course | null>
    completionRegistrations: DataLoader<string, CompletionRegistered[]>
    creditRegistrationStatus: DataLoader<string, CoursesCompletionStatus | null>
  }
}

export interface ServerContext extends BaseContext {
  extraContext?: Record<string, any>
}
