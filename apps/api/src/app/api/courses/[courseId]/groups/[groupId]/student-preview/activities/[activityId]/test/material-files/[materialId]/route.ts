import { downloadTestMaterialFile, getStudentPreviewTestRuntime } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; groupId: string; activityId: string; materialId: string }> };

export function OPTIONS() { return options(); }

export async function GET(_request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, groupId, activityId, materialId } = await params;
    const runtime = await getStudentPreviewTestRuntime(user, courseId, groupId, activityId);
    return json(await downloadTestMaterialFile(runtime.test.settings, materialId));
  });
}
