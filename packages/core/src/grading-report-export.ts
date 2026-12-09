import { getActivityDefinition } from "@cognelo/activity-sdk";
import { exportRecord, getGradingReportExportHandler, type AnswerExportLabels } from "@cognelo/activity-sdk/server";
import type { CurrentUser } from "@cognelo/contracts";
import { prisma } from "@cognelo/db";
import { assertCanGradeGroup } from "./authorization";
import { applyGradebookExceptions, exceptionsForParticipant, loadAssignmentExceptions } from "./activity-assignment-exceptions";
import { getCourseTimeSettings } from "./course-time";
import { forbidden, notFound } from "./errors";
import { getStudentReleasedGrades } from "./gradebook";

type Selection = { participantId?: string; attemptId?: string; submissionId?: string; locale: "en" | "fr" | "zh" | "ar" };

export async function buildGradingReportExport(user: CurrentUser, courseId: string, groupId: string, activityId: string,
  selection: Selection, labels: AnswerExportLabels, signal?: AbortSignal) {
  const teacher = Boolean(selection.participantId);
  if (teacher) await assertCanGradeGroup(user, courseId, groupId);
  else if (selection.attemptId || selection.submissionId) throw forbidden();
  const released = teacher ? undefined : (await getStudentReleasedGrades(user, courseId, groupId, activityId)).rows[0];
  if (!teacher && (!released || released.contentClosed)) throw forbidden();

  const [assignment, participant, clock] = await Promise.all([
    prisma.courseGroupActivity.findFirst({ where: { activityId, groupId, group: { courseId }, activity: { courseId } },
      include: { gradebookItem: true, activity: { include: { activityType: true } }, group: { include: { course: { select: { title: true } } } } } }),
    prisma.courseGroupParticipant.findFirst({ where: { groupId, role: "student", ...(teacher ? { id: selection.participantId } : { userId: user.id }) },
      include: { user: { select: { name: true, firstName: true, lastName: true } } } }),
    getCourseTimeSettings(user, courseId)
  ]);
  if (!assignment || !participant) throw notFound("Grading report");
  const { activity, gradebookItem: item } = assignment;
  const definition = getActivityDefinition(activity.activityType.key);
  const project = getGradingReportExportHandler(activity.activityType.key);
  if (!definition?.grading?.supportsGradingReport || !project) throw notFound("Grading report");
  if (definition.provider.kind === "plugin" && !await prisma.activityPluginInstallation.findFirst({
    where: { key: definition.provider.key, isActivated: true }, select: { key: true }
  })) throw notFound("Grading report");

  const grade = item ? await prisma.grade.findFirst({ where: { gradebookItemId: item.id, participantId: participant.id, isActive: true } }) : null;
  if (released && (!item?.gradesReleased || item.id !== released.gradebookItemId || !grade || grade.selectedAttemptId !== released.selectedAttemptId
      || grade.normalizedScore !== released.score || grade.normalizedMaxScore !== released.maxScore)) throw forbidden();
  const requestedAttempt = selection.submissionId ? null : selection.attemptId ?? released?.challengeAttemptId ?? grade?.selectedAttemptId;
  const attempt = selection.submissionId ? null : await prisma.activityAttempt.findFirst({ where: {
    ...(requestedAttempt ? { id: requestedAttempt } : {}), courseId, groupId, activityId, participantId: participant.id,
    userId: participant.userId, lifecycle: { in: ["submitted", "graded"] }
  }, orderBy: { attemptNumber: "desc" } });
  if (requestedAttempt && !attempt) throw notFound("Submitted attempt");

  const latestForOverride = selection.attemptId && grade && !grade.selectedAttemptId ? await prisma.activityAttempt.findFirst({ where: {
    courseId, groupId, activityId, participantId: participant.id, userId: participant.userId, lifecycle: { in: ["submitted", "graded"] }
  }, orderBy: { attemptNumber: "desc" }, select: { id: true } }) : null;
  const selectedGrade = grade && (grade.selectedAttemptId ? grade.selectedAttemptId === attempt?.id : !selection.attemptId || latestForOverride?.id === attempt?.id)
    && !selection.submissionId ? grade : null;
  const gradeResult = exportRecord(selectedGrade?.normalizedResult);
  const teacherFeedback = teacher ? exportRecord(exportRecord(attempt?.metadata).teacherFeedback) : {};
  const savedFeedback = exportRecord(gradeResult.studentFeedback);
  const feedback = Object.keys(savedFeedback).length ? savedFeedback : teacherFeedback;
  const overrides = item && !selectedGrade ? exceptionsForParticipant(await loadAssignmentExceptions([assignment.id]), assignment.id, participant.id) : null;
  const maxScore = selectedGrade?.normalizedMaxScore ?? (item && overrides ? applyGradebookExceptions(item, overrides).pointsPossible : 100);
  signal?.throwIfAborted();
  const content = await project({ user, audience: teacher ? "teacher" : "student", courseId, groupId,
    activity: { ...activity, config: exportRecord(activity.config), metadata: exportRecord(activity.metadata) },
    participantId: participant.id, studentUserId: participant.userId, coreAttemptId: attempt?.id ?? null,
    pluginAttemptRef: attempt?.pluginAttemptRef ?? null, submissionId: selection.submissionId,
    maxScore, feedback, labels, locale: selection.locale, signal });
  return { ...content, activityTitle: activity.title, courseTitle: assignment.group.course.title, groupTitle: assignment.group.title,
    studentName: [participant.user?.firstName, participant.user?.lastName].filter(Boolean).join(" ") || participant.user?.name
      || [participant.firstName, participant.lastName].filter(Boolean).join(" ") || participant.email,
    timeZone: clock.timeZone, locale: selection.locale,
    submittedAt: content.submittedAt ?? attempt?.submittedAt?.toISOString() ?? null,
    attemptNumber: attempt?.attemptNumber ?? null,
    score: selectedGrade?.normalizedScore ?? null, maxScore,
    published: item?.gradesReleased ?? false,
    override: selectedGrade ? ["manual", "override"].includes(selectedGrade.source) : false,
    comment: typeof savedFeedback.feedbackText === "string" ? savedFeedback.feedbackText : content.comment,
    latePenalty: selectedGrade?.latePenaltyApplied ? selectedGrade.latePenaltyPercent : null,
    revision: selectedGrade?.updatedAt.toISOString() ?? attempt?.updatedAt.toISOString() ?? null };
}
