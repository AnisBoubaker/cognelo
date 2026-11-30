import { uploadTestMaterialFile } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; activityId: string }> };

export function OPTIONS() { return options(); }

export async function POST(request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, activityId } = await params;
    const contentTypeKey = new URL(request.url).searchParams.get("contentTypeKey") ?? "";
    const metadata = await uploadTestMaterialFile(user, { courseId, activityId }, contentTypeKey, request);
    return json({ metadata }, { status: 201 });
  });
}
