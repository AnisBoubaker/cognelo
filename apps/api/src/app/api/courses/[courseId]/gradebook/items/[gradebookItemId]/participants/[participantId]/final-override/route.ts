import { FinalOverrideDecisionSchema } from "@cognelo/contracts";
import { changeFinalOverride, previewFinalOverride } from "@cognelo/core";
import type { NextRequest } from "next/server";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; gradebookItemId: string; participantId: string }> };
export function OPTIONS() { return options(); }
export function GET(_request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const { courseId, ...target } = await params;
    return json(await previewFinalOverride(await requireUser(), courseId, target));
  });
}
export function PATCH(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser(), { courseId, ...target } = await params;
    return json(await changeFinalOverride(user, courseId, target, FinalOverrideDecisionSchema.parse(await readJson(request))));
  });
}
