import { prisma } from "./db-client";
import { hashAiFeedbackValue } from "@cognelo/core";
import { isHomeworkFeedback, objectRecord } from "./rubric";
import { homeworkTestCounts, homeworkTestPassed, type HomeworkFunctionResult, type HomeworkTestResult, type HomeworkTestRun } from "./function-tests";

export function homeworkUnscoredTestSnapshot(value: unknown) {
  const report = objectRecord(value);
  if (!Array.isArray(report.privateTestCases)) return undefined;
  return { key: hashAiFeedbackValue(report), cases: report.privateTestCases as HomeworkTestResult[] };
}

export function homeworkUnscoredTestResults(value: unknown, feedback: unknown) {
  const report = objectRecord(value);
  const run = homeworkUnscoredTestSnapshot(report);
  const results = Array.isArray(report.testResults) ? report.testResults as HomeworkFunctionResult[] : [];
  const overrides = isHomeworkFeedback(feedback) ? feedback.privateUnscoredTestOverrides : undefined;
  if (!run || run.key !== overrides?.runKey) return { results, cases: run?.cases ?? [] };
  return { results: homeworkTestCounts(results, run.cases, overrides.values),
    cases: run.cases.map((test, index) => ({ ...test, passed: homeworkTestPassed(test, overrides.values[index]) })) };
}

export async function saveHomeworkTestRun(submissionId: string, coreAttemptId: string, run: HomeworkTestRun) {
  await prisma.$executeRaw`UPDATE "PluginCodingHomeworkSubmission"
    SET metadata=jsonb_set(metadata,'{privateLatestTestRun}',${JSON.stringify(run)}::jsonb), "updatedAt"=NOW()
    WHERE id=${submissionId} AND "coreAttemptId"=${coreAttemptId} AND kind='final'
      AND status<>'cancelled' AND NOT(metadata ? 'deletion')
      AND coalesce(metadata->'privateLatestTestRun'->>'finishedAt','') <= ${run.finishedAt}`;
}
