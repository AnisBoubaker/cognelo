import type { ServerActivityPlugin } from "@cognelo/activity-sdk/server";
import { AppError, hashAiFeedbackValue } from "@cognelo/core";
import { record } from "./file-preparation";
import { calculateHomeworkFeedback, homeworkFeedbackDraft, homeworkGradingPolicy, isHomeworkFeedback, rubricScore, type HomeworkRubricScore } from "./rubric";
import { homeworkRubricGradingResult } from "./rubric-grading";

type ReviewService = NonNullable<NonNullable<ServerActivityPlugin["aiFeedback"]>["teacherReview"]>;
export const calculatedHomeworkFinal: NonNullable<ReviewService["calculateFinalGrade"]> = async ({ activityId, attemptId, pluginAttemptRef, feedback, transaction }) => {
  if (!isHomeworkFeedback(feedback)) return null;
  const [row] = await transaction.query<Array<{ shared: unknown; teamId: string | null; settings: unknown }>>`
    SELECT source.metadata->'sharedCodeRubric' AS shared, w."teamId", a.settings
    FROM "PluginCodingHomeworkSubmission" s JOIN "PluginCodingHomeworkAssignment" a ON a."activityId"=s."activityId"
    LEFT JOIN "PluginCodingHomeworkWorkspace" w ON w.id=s."workspaceId"
    LEFT JOIN "PluginCodingHomeworkWorkspaceMember" m ON m.id=s."workspaceMemberId"
    LEFT JOIN "PluginCodingHomeworkSubmission" source ON source.id=s."sharedSourceId" AND source."activityId"=a."activityId"
    WHERE s.id=${pluginAttemptRef} AND s."coreAttemptId"=${attemptId} AND s."activityId"=${activityId}
      AND s.kind='final' AND s.status<>'cancelled' AND NOT (s.metadata ? 'deletion')
      AND (s."workspaceId" IS NULL OR (m."currentSubmissionId"=s.id AND m."workspaceId"=w.id AND w."currentSubmissionId"=source.id))`;
  if (!row) return null;
  const policy = homeworkGradingPolicy(row.settings);
  if (!policy.enabled || feedback.codeWeightPercent !== policy.codeWeightPercent || (feedback.testWeightPercent ?? 0) !== policy.testWeightPercent ||
      feedback.questionsWeightPercent !== policy.questionsWeightPercent) return null;
  let calculated = calculateHomeworkFeedback(feedback);
  if (row.teamId && feedback.codeWeightPercent > 0) {
    const shared = record(row.shared);
    if (typeof shared.revision !== "string" || !shared.code || shared.policyHash !== hashAiFeedbackValue(policy.code)) return null;
    const merged = homeworkSharedGrading.mergeFeedback(feedback, shared, shared.revision, shared.policyHash as string);
    if (!isHomeworkFeedback(merged.feedback)) return null;
    calculated = merged.feedback;
  }
  const gradingResult = homeworkRubricGradingResult(calculated);
  return calculated.combinedScore !== null && gradingResult ? { feedback: calculated, gradingResult } : null;
};

export const homeworkSharedGrading: NonNullable<ServerActivityPlugin["sharedGrading"]> = {
  async synchronize({ activityId, groupId, pluginAttemptRef, feedback, teacherReview, transaction: sql }) {
    if (!isHomeworkFeedback(feedback)) return [];
    const scoreOverride = feedback.privateComponentOverrides?.code;
    if (!teacherReview && rubricScore(feedback.code) === null && scoreOverride === undefined && !feedback.privateSharedCodeRevision) return [];
    const [child] = await sql.query<Array<{ sharedSourceId: string | null; workspaceMemberId: string | null }>>`
      SELECT "sharedSourceId", "workspaceMemberId" FROM "PluginCodingHomeworkSubmission"
      WHERE id=${pluginAttemptRef} AND "activityId"=${activityId} AND "groupId"=${groupId} AND kind='final' AND status<>'cancelled'`;
    if (!child?.sharedSourceId) return [];
    const [source] = await sql.query<Array<{ metadata: unknown; settings: unknown }>>`SELECT s.metadata, a.settings FROM "PluginCodingHomeworkSubmission" s
      JOIN "PluginCodingHomeworkAssignment" a ON a."activityId"=s."activityId"
      JOIN "PluginCodingHomeworkWorkspace" w ON w."currentSubmissionId"=s.id
      JOIN "PluginCodingHomeworkWorkspaceMember" m ON m."workspaceId"=w.id AND m."currentSubmissionId"=${pluginAttemptRef}
      WHERE s.id=${child.sharedSourceId} AND s."activityId"=${activityId} AND s."groupId"=${groupId} AND s.status<>'cancelled'
      FOR UPDATE OF s`;
    if (!source) throw new AppError(409, "HOMEWORK_SHARED_SUBMISSION_CHANGED", "The shared hand-in changed. Refresh before grading.");
    const policy = teacherReview ? homeworkGradingPolicy(source.settings) : undefined;
    const policyHash = policy ? hashAiFeedbackValue(policy.code) : feedback.privateCodePolicyHash;
    if (policy && feedback.privateCodePolicyHash && feedback.privateCodePolicyHash !== policyHash) {
      throw new AppError(409, "HOMEWORK_SHARED_GRADING_CONFLICT", "The code rubric settings changed. Reopen the review before saving.");
    }
    const previous = record(record(source.metadata).sharedCodeRubric);
    const revision = hashAiFeedbackValue(scoreOverride === undefined ? feedback.code : [feedback.code, scoreOverride]);
    if (previous.revision && previous.revision !== feedback.privateSharedCodeRevision && previous.revision !== revision) throw new AppError(409, "HOMEWORK_SHARED_GRADING_CONFLICT", "A teammate's code rubric changed during this review. Reopen the review before saving.");
    const shared = { code: feedback.code, scoreOverride, revision, policyHash };
    await sql.execute`UPDATE "PluginCodingHomeworkSubmission" SET metadata=jsonb_set(metadata,'{sharedCodeRubric}',${JSON.stringify(shared)}::jsonb), "updatedAt"=NOW() WHERE id=${child.sharedSourceId}`;
    const members = await sql.query<Array<{ coreAttemptId: string; questionIds: string[] }>>`SELECT s."coreAttemptId",
      CASE WHEN ${Boolean(teacherReview)} THEN ARRAY(SELECT q.id FROM "PluginCodingHomeworkChallengeQuestion" q
        WHERE q."submissionId"=s.id ORDER BY q."orderIndex") ELSE ARRAY[]::text[] END AS "questionIds"
      FROM "PluginCodingHomeworkSubmission" s
      JOIN "PluginCodingHomeworkWorkspaceMember" m ON m.id=s."workspaceMemberId" AND m."currentSubmissionId"=s.id
      WHERE s."sharedSourceId"=${child.sharedSourceId} AND s."activityId"=${activityId} AND s."groupId"=${groupId}
        AND s.kind='final' AND s.status<>'cancelled' AND s."coreAttemptId" IS NOT NULL AND NOT(s.metadata ? 'deletion') ORDER BY s."coreAttemptId"`;
    return members.map(member => ({ attemptId: member.coreAttemptId, component: { code: feedback.code, scoreOverride }, revision, policyHash,
      ...(policy && { draftFeedback: homeworkFeedbackDraft(policy, member.questionIds) }) }));
  },
  mergeFeedback(value, component, revision, policyHash) {
    if (!isHomeworkFeedback(value)) return { feedback: value };
    const { code, scoreOverride } = component as { code: HomeworkRubricScore; scoreOverride?: number };
    const overrides = { ...value.privateComponentOverrides };
    if (scoreOverride === undefined || !value.codeWeightPercent) delete overrides.code;
    else overrides.code = scoreOverride;
    const feedback = calculateHomeworkFeedback({ ...value, code, privateComponentOverrides: overrides,
      privateSharedCodeRevision: revision, privateCodePolicyHash: policyHash ?? value.privateCodePolicyHash });
    return { feedback, gradingResult: homeworkRubricGradingResult(feedback) };
  }
};
