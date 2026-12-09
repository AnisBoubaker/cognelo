import { prisma } from "./db-client";
import type { HomeworkTestRun } from "./function-tests";

export async function saveHomeworkTestRun(submissionId: string, coreAttemptId: string, run: HomeworkTestRun) {
  await prisma.$executeRaw`UPDATE "PluginCodingHomeworkSubmission"
    SET metadata=jsonb_set(metadata,'{privateLatestTestRun}',${JSON.stringify(run)}::jsonb), "updatedAt"=NOW()
    WHERE id=${submissionId} AND "coreAttemptId"=${coreAttemptId} AND kind='final'
      AND status<>'cancelled' AND NOT(metadata ? 'deletion')
      AND coalesce(metadata->'privateLatestTestRun'->>'finishedAt','') <= ${run.finishedAt}`;
}
