import { NextRequest } from "next/server";
import { z } from "zod";
import { suggestSavedActivityKnowledge } from "@cognelo/core";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";

type Params = { params: Promise<{ activityBankId: string; bankActivityId: string }> };
export function OPTIONS() { return options(); }
export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { activityBankId, bankActivityId } = await params;
    z.object({}).strict().parse(await readJson(request, undefined, { allowEmpty: true }));
    return json(await suggestSavedActivityKnowledge(user, { activityBankId, activityId: bankActivityId }, request.signal));
  });
}
