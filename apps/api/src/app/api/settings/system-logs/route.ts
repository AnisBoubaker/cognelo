import { listSystemLogs } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

export function OPTIONS() { return options(); }
export function GET(request: Request) {
  return handleRoute(async () => json(await listSystemLogs(await requireUser(), Object.fromEntries(new URL(request.url).searchParams))));
}
