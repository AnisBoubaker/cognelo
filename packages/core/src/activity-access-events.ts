import type { ActivityAccessDenialReason, ActivityAccessEventType, CurrentUser } from "@cognelo/contracts";
import { prisma } from "@cognelo/db";
import { canManageCourse } from "./authorization";

export async function recordActivityAccessEvent(input: {
  user: CurrentUser;
  courseId: string;
  groupId: string;
  activityId: string;
  entryId: string;
  type: ActivityAccessEventType;
  denialReason?: ActivityAccessDenialReason;
}) {
  const { user, courseId, groupId, activityId, entryId, type, denialReason } = input;
  const student = { userId: user.id, role: "student" as const };
  // Resolve both IDs within the same assignment, even if the ordinary entry guard denied access.
  const assignment = await prisma.courseGroupActivity.findFirst({
    where: { activityId, groupId, activity: { courseId }, group: { courseId, participants: { some: student } } },
    select: {
      id: true,
      group: { select: { participants: { where: student, select: { id: true }, orderBy: { id: "asc" }, take: 1 } } }
    }
  });
  const participant = assignment?.group.participants[0];
  if (!assignment || !participant || await canManageCourse(user, courseId)) return;
  await prisma.activityAccessEvent.createMany({
    data: { groupActivityId: assignment.id, participantId: participant.id, entryId, type, denialReason },
    skipDuplicates: true
  });
}
