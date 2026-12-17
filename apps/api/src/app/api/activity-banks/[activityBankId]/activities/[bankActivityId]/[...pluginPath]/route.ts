import { readBoundedJson, MAX_UPLOAD_JSON_BYTES, withTestAiAuthoringContext } from "@cognelo/core";
import { NextRequest } from "next/server";
import { resolvePluginRoute } from "@cognelo/activity-sdk/server";
import { AppError, assertActivityTypePluginEnabled, assertCanManageActivityBank, getBankActivity, recordBankPluginEdit } from "@cognelo/core";
import { handleRoute, json, options, requireUser } from "@/lib/http";

type Params = { params: Promise<{ activityBankId: string; bankActivityId: string; pluginPath: string[] }> };

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return options();
}

async function dispatchPluginRoute(request: NextRequest, params: Awaited<Params["params"]>) {
  const user = await requireUser();
  const { activityBankId, bankActivityId, pluginPath } = params;
  if (request.method !== "GET") await assertCanManageActivityBank(user, activityBankId);
  const activity = await getBankActivity(user, activityBankId, bankActivityId);

  await assertActivityTypePluginEnabled(activity.activityType.key);
  const route = resolvePluginRoute(activity.activityType.key, pluginPath);
  if (!route) {
    throw new AppError(404, "PLUGIN_ROUTE_NOT_FOUND", "The requested plugin route does not exist for this activity.");
  }

  if (request.method === "GET" && !route.bankReadable) await assertCanManageActivityBank(user, activityBankId);
  const method = request.method as keyof typeof route.methods;
  const handler = route.methods[method];
  if (!handler) {
    throw new AppError(405, "METHOD_NOT_ALLOWED", "This plugin route does not support that HTTP method.");
  }

  const payload = await withTestAiAuthoringContext({ user, activityBankId, activityId: activity.id }, () => handler({
    request,
    context: {
      user,
      activityBankId,
      activityId: activity.id,
      path: pluginPath,
      activity: {
        id: activity.id,
        title: activity.title,
        description: activity.description,
        lifecycle: activity.lifecycle,
        config: (activity.config as Record<string, unknown> | null) ?? undefined,
        metadata: (activity.metadata as Record<string, unknown> | null) ?? undefined,
        activityType: {
          key: activity.activityType.key,
          name: activity.activityType.name,
          description: activity.activityType.description
        }
      }
    },
    readJson: async () => {
      return readBoundedJson(request, MAX_UPLOAD_JSON_BYTES);
    }
  }));

  const audit = method === "GET" ? undefined : route.bankWriteMethods?.[method];
  if ((audit === true || audit?.(payload)) && (!(payload instanceof Response) || payload.ok)) {
    await recordBankPluginEdit(user, activityBankId, activity, route.path);
  }
  return json(payload);
}

export async function GET(request: NextRequest, { params }: Params) {
  return handleRoute(async () => dispatchPluginRoute(request, await params));
}

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => dispatchPluginRoute(request, await params));
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleRoute(async () => dispatchPluginRoute(request, await params));
}

export async function PUT(request: NextRequest, { params }: Params) {
  return handleRoute(async () => dispatchPluginRoute(request, await params));
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return handleRoute(async () => dispatchPluginRoute(request, await params));
}
