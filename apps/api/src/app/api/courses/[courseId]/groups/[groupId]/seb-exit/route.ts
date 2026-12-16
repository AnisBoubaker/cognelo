import { handleRoute, json, options, requireUser } from "@/lib/http";
import { submittedSebQuitUrl } from "@/lib/safe-exam-browser";

type Params = { params: Promise<{ courseId: string; groupId: string }> };

export function OPTIONS() { return options(); }

export async function GET(request: Request, { params }: Params) {
  return handleRoute(async () => {
    const { courseId, groupId } = await params;
    const activityId = new URL(request.url).searchParams.get("activityId") ?? undefined;
    return json({ quitUrl: await submittedSebQuitUrl(await requireUser(), courseId, groupId, activityId) });
  });
}
