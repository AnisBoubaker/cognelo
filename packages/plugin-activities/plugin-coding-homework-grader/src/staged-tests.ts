import type { PluginGradingDeferredResult, PluginGradingResult, StagedTestGrading, TestReviewRecovery } from "@cognelo/activity-sdk/server";
import { AppError, getTeacherAttemptAiFeedbackReview, gradingReviewRevision } from "@cognelo/core";
import { prisma as core } from "@cognelo/db";
import { prisma } from "./db-client";
import { HomeworkIsolationReview } from "./function-isolation";
import { runSavedHomeworkTests } from "./function-test-service";
import type { HomeworkPlannedTest, HomeworkTestResult, HomeworkTestRun } from "./function-tests";
import { readHomeworkTestContext } from "./test-context";
import { homeworkGradingPolicy } from "./rubric";
import { createHomeworkFeedbackDraft, homeworkReviewSubmission, isolationReview, scoredHomeworkTests, suitesToRun } from "./rubric-grading";

type Member = {
  attemptId: string; submissionId: string; updatedAt: string;
  result: PluginGradingResult | PluginGradingDeferredResult; reviewRecovery?: TestReviewRecovery;
};
type Prepared = { assignmentVersion: string; referenceVersion: string; sourceId: string; members: Member[]; report: HomeworkTestRun; unscored?: Record<string, unknown> };
const changed = () => new AppError(409, "HOMEWORK_GRADING_CONFLICT", "The homework, team hand-in or grade changed. Refresh and rerun the tests.");

export const stagedHomeworkTests: StagedTestGrading = {
  async prepare({ user, courseId, activityId, teamId, targets, signal, report: progress }) {
    const assignment = await prisma.pluginCodingHomeworkAssignment.findUniqueOrThrow({ where: { activityId } });
    const reference = await prisma.pluginCodingHomeworkTeacherSolution.findUniqueOrThrow({ where: { ownerKind_ownerId: { ownerKind: "course_activity", ownerId: activityId } }, select: { updatedAt: true } });
    const suites = suitesToRun(homeworkGradingPolicy(assignment.settings));
    if (!suites.length) throw new AppError(409, "HOMEWORK_TESTS_INCOMPLETE", "No eligible function tests are configured.");
    const members = await Promise.all(targets.map(async target => {
      const context = { user, courseId, activityId, groupId: target.groupId, coreAttemptId: target.attemptId, pluginAttemptRef: target.pluginAttemptRef };
      const { attempt, submission } = await homeworkReviewSubmission(context);
      const [grade, review, draft] = await Promise.all([
        core.grade.findUnique({ where: { gradebookItemId_participantId: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId } }, select: { updatedAt: true } }),
        getTeacherAttemptAiFeedbackReview(user, courseId, attempt.id), createHomeworkFeedbackDraft(context)
      ]);
      return { attempt, submission, draft, previous: review.feedback, gradingReviews: review.gradingReviews,
        expected: { attemptUpdatedAt: attempt.updatedAt.toISOString(), gradeUpdatedAt: grade?.updatedAt.toISOString() ?? null } };
    }));
    const first = members[0].submission;
    const sourceId = first.sharedSourceId ?? first.id;
    if (teamId && !first.sharedSourceId || members.some(m => (m.submission.workspace?.teamId ?? undefined) !== teamId ||
      (m.submission.sharedSourceId ?? m.submission.id) !== sourceId)) throw changed();
    const files = first.sharedSourceId ? await prisma.pluginCodingHomeworkSubmissionFile.findMany({ where: { submissionId: sourceId }, orderBy: { path: "asc" } }) : first.files;
    const testContext = await readHomeworkTestContext(first);
    const cases: HomeworkTestResult[] = [];
    const plannedCases: HomeworkPlannedTest[] = [];
    let result: Awaited<ReturnType<typeof runSavedHomeworkTests>> | undefined;
    let isolation: HomeworkIsolationReview | undefined;
    try { result = await runSavedHomeworkTests(activityId, assignment.languageKey, suites, files,
      { cases, plannedCases, globalContext: testContext.code, signal, report: progress }); }
    catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof HomeworkIsolationReview)) throw error;
      isolation = error;
    }
    signal.throwIfAborted();
    const report: HomeworkTestRun = { cases, plannedCases, testContextRevision: testContext.revision, finishedAt: new Date().toISOString(),
      ...(isolation && { interrupted: true, error: isolation.message }) };
    const prepared: Prepared = { assignmentVersion: assignment.updatedAt.toISOString(), referenceVersion: reference.updatedAt.toISOString(), sourceId, report,
      ...(result?.testScore === null && { unscored: { testResults: result.testResults, privateTestCases: result.privateTestCases, finishedAt: report.finishedAt } }),
      members: members.map(m => {
        const review = m.gradingReviews.find(item => item.reasonCode === "coding-homework-grader.isolation" && item.testItemAttemptId === null);
        const affectedFunction = review?.message.match(/isolating (\S+) loses required context/)?.[1];
        const recoveredCases = cases.filter(item => item.name === affectedFunction && item.weight);
        const revision = review && testContext.code && result?.testScore != null && recoveredCases.length &&
          recoveredCases.every(item => item.execution && item.execution.status !== "Compilation Error") ? gradingReviewRevision([review]) : null;
        return { attemptId: m.attempt.id, submissionId: m.submission.id, updatedAt: m.submission.updatedAt.toISOString(),
          reviewRecovery: revision && review ? { reasonCode: review.reasonCode, revision } : undefined,
          result: isolation ? { deferred: true, reason: isolation.message, reviewRequired: isolationReview(isolation, m.submission.id) } :
            result && result.testScore !== null ? scoredHomeworkTests(m.draft, m.previous, result, report, m.expected) :
            { deferred: true, reason: "Unscored function test results are available in Review and grade." } };
      })
    };
    return { payload: prepared, reviewReason: isolation?.message, feedbackByAttempt: Object.fromEntries(prepared.members.flatMap(m =>
      "deferred" in m.result || !m.result.componentFeedback ? [] : [[m.attemptId, m.result.componentFeedback.feedback]])),
      reviewRecoveryByAttempt: Object.fromEntries(prepared.members.flatMap(m => m.reviewRecovery ? [[m.attemptId, m.reviewRecovery]] : [])) };
  },
  async publish({ activityId, targets, payload, transaction }) {
    const prepared = payload as Prepared;
    if (targets.length !== prepared.members.length) throw changed();
    const [source] = await transaction.query<Array<{ revision: string | null }>>`
      SELECT metadata#>>'{privateTestContext,revision}' AS revision FROM "PluginCodingHomeworkSubmission"
      WHERE id=${prepared.sourceId} AND "activityId"=${activityId} AND status<>'cancelled' AND NOT(metadata ? 'deletion')
      FOR UPDATE`;
    if (!source || source.revision !== (prepared.report.testContextRevision ?? null)) throw changed();
    for (const member of prepared.members) {
      if (!targets.some(t => t.attemptId === member.attemptId && t.pluginAttemptRef === member.submissionId)) throw changed();
      const count = await transaction.execute`UPDATE "PluginCodingHomeworkSubmission" s
        SET metadata = s.metadata || ${JSON.stringify({ privateLatestTestRun: prepared.report, ...(prepared.unscored && { unscoredTestRun: prepared.unscored }) })}::jsonb, "updatedAt"=now()
        FROM "PluginCodingHomeworkAssignment" a WHERE s.id=${member.submissionId} AND s."coreAttemptId"=${member.attemptId}
        AND s."activityId"=a."activityId" AND a."activityId"=${activityId} AND a."updatedAt"=${new Date(prepared.assignmentVersion)}
        AND EXISTS (SELECT 1 FROM "PluginCodingHomeworkTeacherSolution" ref WHERE ref."ownerKind"='course_activity' AND ref."ownerId"=a."activityId" AND ref."updatedAt"=${new Date(prepared.referenceVersion)})
        AND s."updatedAt"=${new Date(member.updatedAt)} AND COALESCE(s."sharedSourceId",s.id)=${prepared.sourceId}
        AND s.kind='final' AND s.status<>'cancelled' AND NOT(s.metadata ? 'deletion')
        AND (s."workspaceMemberId" IS NULL OR EXISTS (SELECT 1 FROM "PluginCodingHomeworkWorkspaceMember" m
          JOIN "PluginCodingHomeworkWorkspace" w ON w.id=m."workspaceId" WHERE m.id=s."workspaceMemberId"
          AND m."currentSubmissionId"=s.id AND w."currentSubmissionId"=s."sharedSourceId"))`;
      if (count !== 1) throw changed();
    }
    return prepared.members.map(({ attemptId, result, reviewRecovery }) => ({ attemptId, result, reviewRecovery }));
  }
};
