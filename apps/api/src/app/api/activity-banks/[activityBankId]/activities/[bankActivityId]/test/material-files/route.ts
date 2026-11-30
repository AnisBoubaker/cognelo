import { uploadTestMaterialFile } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ activityBankId: string; bankActivityId: string }> };

export function OPTIONS() { return options(); }

export async function POST(request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { activityBankId, bankActivityId } = await params;
    const contentTypeKey = new URL(request.url).searchParams.get("contentTypeKey") ?? "";
    const metadata = await uploadTestMaterialFile(user, { activityBankId, activityId: bankActivityId }, contentTypeKey, request);
    return json({ metadata }, { status: 201 });
  });
}
