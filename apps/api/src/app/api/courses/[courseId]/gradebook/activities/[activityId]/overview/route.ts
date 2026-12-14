import { NextRequest } from "next/server";
import { getActivityClassAssessmentOverview } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; activityId: string }> };

export function OPTIONS() { return options(); }

export async function GET(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, activityId } = await params;
    const groupId = request.nextUrl.searchParams.get("groupId") || undefined;
    return json(await getActivityClassAssessmentOverview(user, courseId, activityId, groupId));
  });
}
