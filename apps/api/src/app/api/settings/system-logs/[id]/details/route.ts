import { getSystemLogDetails } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

export function OPTIONS() { return options(); }
export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => json(await getSystemLogDetails(await requireUser(), (await params).id)));
}
