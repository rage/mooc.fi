import DataLoader from "dataloader"

import { Course } from "../generated/prisma"
import { ExtendedPrismaClient } from "../prisma"

/** Course by id. */
export function createCourseLoader(prisma: ExtendedPrismaClient) {
  return new DataLoader<string, Course | null>(async (ids) => {
    const courses = await prisma.course.findMany({
      where: { id: { in: [...ids] } },
    })
    const byId = new Map(courses.map((course) => [course.id, course]))

    return ids.map((id) => byId.get(id) ?? null)
  })
}
