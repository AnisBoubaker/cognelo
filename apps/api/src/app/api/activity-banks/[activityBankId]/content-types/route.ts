import { assertCanViewActivityBank, listActiveContentTypeDefinitions, listEnabledContentTypeDefinitions } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ activityBankId: string }> };

export function OPTIONS() {
  return options();
}

export async function GET(_request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { activityBankId } = await params;
    await assertCanViewActivityBank(user, activityBankId);
    const contentTypes = await listEnabledContentTypeDefinitions();
    const activeContentTypes = await listActiveContentTypeDefinitions();
    return json({ contentTypes, activeContentTypes });
  });
}
