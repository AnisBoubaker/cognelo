import type { NextRequest } from "next/server";
import { runBankActivityDeletedHooks, runCourseActivityPublishedToBankHooks } from "@cognelo/activity-sdk/server";
import { createBankCopyFromCourse, discardIncompleteBankCopy, linkCourseActivityToBank } from "@cognelo/core";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; activityId: string }> };
export function OPTIONS() { return options(); }

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, activityId } = await params;
    const input = await readJson(request, 4096) as { activityBankId?: string } | null;
    const { source, copy } = await createBankCopyFromCourse(user, courseId, activityId, input?.activityBankId);
    try {
      await runCourseActivityPublishedToBankHooks({
        user, courseId, bankActivityId: copy.id, activityVersionId: copy.currentVersionId!,
        activity: {
          id: source.id, bankActivityId: copy.id, activityVersionId: copy.currentVersionId, title: source.title,
          description: source.description, lifecycle: source.lifecycle, activityType: source.activityType,
          config: source.config as Record<string, unknown>, metadata: source.metadata as Record<string, unknown>
        }
      });
      await linkCourseActivityToBank(user, source, copy);
      return json({ bankActivityId: copy.id }, { status: 201 });
    } catch (error) {
      const discarded = await discardIncompleteBankCopy(user, copy.bankId, copy.id);
      await runBankActivityDeletedHooks({ user, activityBankId: copy.bankId, ...discarded });
      throw error;
    }
  });
}
