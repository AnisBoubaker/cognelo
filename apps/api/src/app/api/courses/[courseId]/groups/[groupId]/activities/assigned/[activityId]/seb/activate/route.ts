import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "@cognelo/core";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";
import { createSafeExamBrowserSession, safeExamBrowserAccessCookie } from "@/lib/safe-exam-browser";
import { withActivityAccessAudit } from "@/lib/activity-access-audit";

type Params = { params: Promise<{ courseId: string; groupId: string; activityId: string }> };

const inputSchema = z.object({
  token: z.string().min(1),
  configKeyHash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  version: z.string().max(300).optional()
});

export function OPTIONS() {
  return options();
}

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, groupId, activityId } = await params;
    const input = inputSchema.parse(await readJson(request));
    return withActivityAccessAudit(request, { user, courseId, groupId, activityId }, async (record) => {
      const session = await createSafeExamBrowserSession(user, input.token, request, input.configKeyHash);
      if (session.scope.courseId !== courseId || session.scope.groupId !== groupId || session.scope.activityId !== activityId) {
        throw new AppError(403, "SAFE_EXAM_BROWSER_LAUNCH_SCOPE_INVALID", "This launch link belongs to another activity.");
      }
      const response = json({ accessGranted: true });
      response.cookies.set(safeExamBrowserAccessCookie(session.accessToken));
      await record("seb_activated");
      return response;
    }, { activation: true });
  });
}
