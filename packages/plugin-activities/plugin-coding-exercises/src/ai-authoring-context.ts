import type { ActivitySolutionContent } from "@cognelo/activity-sdk";
import type { ActivityAiAuthoringContext } from "@cognelo/activity-sdk/server";
import { prisma } from "./db-client";
import { parseCodingExerciseConfig, parseCodingExercisePrivateConfig } from "./coding-exercises";
import { codingFiles, referenceCodingFiles } from "./coding-files";

export async function getCodingAiAuthoringContext({ activity, scope }: ActivityAiAuthoringContext): Promise<ActivitySolutionContent> {
  const config = parseCodingExerciseConfig(activity.config);
  const reference = scope === "bank"
    ? await prisma.pluginBankCodingExerciseReferenceSolution.findUnique({ where: { bankActivityId: activity.id } })
    : await prisma.pluginCodingExerciseReferenceSolution.findUnique({ where: { activityId: activity.id } });
  const blocks: ActivitySolutionContent["blocks"] = [{ kind: "markdown", markdown: config.prompt }];
  for (const file of codingFiles(config)) {
    blocks.push({ kind: "code", title: `Student scaffold: ${file.name}`, language: config.language, code: config.responseMode === "blanks" ? file.blankTemplate ?? "" : file.starterCode });
  }
  if (reference) {
    for (const file of referenceCodingFiles(config, parseCodingExercisePrivateConfig(reference.privateConfig), reference.sourceCode)) {
      blocks.push({ kind: "code", title: `Reference solution: ${file.name}`, language: config.language, code: file.sourceCode });
    }
  }
  return { blocks };
}
