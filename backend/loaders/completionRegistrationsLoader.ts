import DataLoader from "dataloader"

import { CompletionRegistered } from "../generated/prisma"
import { ExtendedPrismaClient } from "../prisma"

/** A completion's registrations, by completion id. */
export function createCompletionRegistrationsLoader(
  prisma: ExtendedPrismaClient,
) {
  return new DataLoader<string, CompletionRegistered[]>(
    async (completionIds) => {
      const registrations = await prisma.completionRegistered.findMany({
        where: { completion_id: { in: [...completionIds] } },
      })
      const byCompletionId = new Map<string, CompletionRegistered[]>()
      for (const registration of registrations) {
        const completionId = registration.completion_id!
        byCompletionId.set(completionId, [
          ...(byCompletionId.get(completionId) ?? []),
          registration,
        ])
      }

      return completionIds.map((id) => byCompletionId.get(id) ?? [])
    },
  )
}
