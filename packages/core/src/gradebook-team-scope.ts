import { getActivityDefinition } from "@cognelo/activity-sdk";
import type { GradingTeamScope } from "@cognelo/contracts";
import { prisma, type Prisma } from "@cognelo/db";
import { activityTeamAssignment, activityTeamworkEnabled } from "./activity-teamwork";
import { AppError } from "./errors";

type Database = Pick<Prisma.TransactionClient, "courseGroupActivity" | "activityAttempt">;
const changed = () => new AppError(409, "GRADING_TEAM_CHANGED", "The team or its submissions changed. Refresh the results and try again.");

/** Used after grading authorization. Resolve the assignment's current grouping;
 * a team from another section or another grouping cannot match this roster. */
export async function gradingTeamParticipants(courseId: string, activityId: string, scope: GradingTeamScope, db: Database = prisma): Promise<Prisma.CourseGroupParticipantWhereInput> {
  const assignment = await db.courseGroupActivity.findFirst({
    where: { groupId: scope.groupId, activityId, group: { courseId }, activity: { courseId } },
    select: { metadata: true, activity: { select: { metadata: true, activityType: { select: { key: true } } } } }
  });
  const grouping = activityTeamAssignment(assignment?.metadata);
  if (!assignment || !grouping || !activityTeamworkEnabled(assignment.activity.metadata) ||
      !getActivityDefinition(assignment.activity.activityType.key)?.supportsTeamwork) throw changed();
  return { groupId: scope.groupId, role: "student", teamMemberships: { some: {
    groupingId: grouping.groupingId, teamId: scope.teamId, team: { grouping: { groupId: scope.groupId } }
  } } };
}

export async function assertGradingTeamAttempts(courseId: string, activityId: string, scope: GradingTeamScope, attemptIds: string[], db: Database = prisma) {
  const participant = await gradingTeamParticipants(courseId, activityId, scope, db);
  const count = await db.activityAttempt.count({ where: { courseId, activityId, groupId: scope.groupId, participant,
    id: { in: attemptIds }, assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } } });
  if (count !== attemptIds.length) throw changed();
}
