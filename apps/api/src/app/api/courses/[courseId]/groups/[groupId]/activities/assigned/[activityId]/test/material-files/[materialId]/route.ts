import { downloadTestMaterialFile, getTestRuntime, notFound } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";
import { requireSafeExamBrowserAccess } from "@/lib/safe-exam-browser";

type Params = { params: Promise<{ courseId: string; groupId: string; activityId: string; materialId: string }> };

export function OPTIONS() { return options(); }

export async function GET(request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, groupId, activityId, materialId } = await params;
    await requireSafeExamBrowserAccess(request, user, courseId, groupId, activityId);
    const query = new URL(request.url).searchParams;
    const view = query.get("view") === "previous" ? "previous" : "attempt";
    const runtime = await getTestRuntime(user, courseId, groupId, activityId, view, query.get("sessionId"));
    if (!runtime.attempt || runtime.resume.blocked || (runtime.attempt.lifecycle === "started" && runtime.timing.isExpired)) throw notFound("Test material");
    return json(await downloadTestMaterialFile(runtime.test.settings, materialId));
  });
}
