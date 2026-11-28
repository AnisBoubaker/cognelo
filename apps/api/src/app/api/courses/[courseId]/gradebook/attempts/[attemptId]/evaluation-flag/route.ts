import type { NextRequest } from "next/server";
import { getEvaluationFlagReview, saveEvaluationFlagDecision } from "@cognelo/core";
import { EvaluationFlagDecisionInputSchema } from "@cognelo/contracts";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; attemptId: string }> };
export function OPTIONS() { return options(); }
export function GET(_request: NextRequest, { params }: Params) { return handleRoute(async () => {
  const user = await requireUser(), { courseId, attemptId } = await params;
  return json(await getEvaluationFlagReview(user, courseId, attemptId));
}); }
export function PATCH(request: NextRequest, { params }: Params) { return handleRoute(async () => {
  const user = await requireUser(), { courseId, attemptId } = await params;
  return json(await saveEvaluationFlagDecision(user, courseId, attemptId, EvaluationFlagDecisionInputSchema.parse(await readJson(request))));
}); }
