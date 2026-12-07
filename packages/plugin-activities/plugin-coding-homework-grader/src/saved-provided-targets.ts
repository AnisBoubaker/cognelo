import { prisma } from "./db-client";
import { providedTargetsSchema } from "./provided-targets";

export async function savedProvidedTargets(activityId: string) {
  const row = await prisma.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId }, select: { requirements: true } });
  return providedTargetsSchema.parse(row?.requirements ?? {});
}
