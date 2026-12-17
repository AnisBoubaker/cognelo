import type { NextRequest } from "next/server";
import { assertCanViewActivityBank, changeBankAccess, getBankAccess, getBankEvents, searchBankCollaborators } from "@cognelo/core";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";

type Params = { params: Promise<{ activityBankId: string }> };
export function OPTIONS() { return options(); }

export async function GET(request: Request, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { activityBankId } = await params;
    const query = new URL(request.url).searchParams;
    if (query.has("self")) return json({ permissions: await assertCanViewActivityBank(user, activityBankId) });
    if (query.has("q")) return json({ users: await searchBankCollaborators(user, activityBankId, query.get("q")!) });
    if (query.has("history")) return json({ events: await getBankEvents(user, activityBankId, query.get("cursor") || undefined) });
    return json({ grants: await getBankAccess(user, activityBankId) });
  });
}

export async function PUT(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { activityBankId } = await params;
    await changeBankAccess(user, activityBankId, await readJson(request, 4096));
    return json({ grants: await getBankAccess(user, activityBankId) });
  });
}
