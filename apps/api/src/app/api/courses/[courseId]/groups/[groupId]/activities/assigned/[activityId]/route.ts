import { NextRequest } from "next/server";
import { getGroupAssignedActivity, projectStudentActivity } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";
import { requireSafeExamBrowserAccess } from "@/lib/safe-exam-browser";
import { withActivityAccessAudit } from "@/lib/activity-access-audit";

type Params = { params: Promise<{ courseId: string; groupId: string; activityId: string }> };

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return options();
}

export async function GET(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, groupId, activityId } = await params;
    return withActivityAccessAudit(request, { user, courseId, groupId, activityId }, async (record) => {
      await requireSafeExamBrowserAccess(request, user, courseId, groupId, activityId, { preparation: true });
      const activity = await getGroupAssignedActivity(user, courseId, groupId, activityId);
      const response = json({ activity: { ...projectStudentActivity(activity), assignment: { ...activity.assignment, config: {} } } });
      await record("activity_opened");
      return response;
    });
  });
}
