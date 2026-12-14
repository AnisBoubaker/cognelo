import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PluginRouteDefinition } from "@cognelo/activity-sdk/server";
import { AppError, assertCanGradeGroup } from "@cognelo/core";
import { prisma as core } from "@cognelo/db";
import { prisma } from "./db-client";
import { maxHomeworkTestContextLength, type HomeworkTestContext } from "./function-tests";

const contextSchema = z.object({
  code: z.string().max(maxHomeworkTestContextLength).refine(code => !code.includes("\0"), "Use text source code."),
  revision: z.uuid().nullable()
});
const inputSchema = contextSchema.extend({ attemptId: z.string().min(1).max(120) }).strict();
const changed = () => new AppError(409, "HOMEWORK_TEST_CONTEXT_CHANGED", "The test context or submission changed. Reopen the review before saving.");

export async function readHomeworkTestContext(submission: { sharedSourceId: string | null; activityId: string; groupId: string; metadata: unknown }) {
  const owner = submission.sharedSourceId ? await prisma.pluginCodingHomeworkSubmission.findFirst({
    where: { id: submission.sharedSourceId, activityId: submission.activityId, groupId: submission.groupId, kind: "team_source", status: { not: "cancelled" } },
    select: { metadata: true }
  }) : submission;
  if (!owner) throw changed();
  return testContextFromMetadata(owner.metadata);
}

function testContextFromMetadata(metadata: unknown): HomeworkTestContext {
  const saved = metadata && typeof metadata === "object" && "privateTestContext" in metadata ? metadata.privateTestContext : undefined;
  return contextSchema.safeParse(saved).data ?? { code: "", revision: null };
}

export const homeworkTestContextRoute: PluginRouteDefinition = {
  path: "coding-homework-grader/test-context",
  activityTypeKeys: ["coding-homework-grader"],
  methods: {
    PUT: async ({ context, readJson }) => {
      const { user, courseId, groupId, activityId } = context;
      if (!courseId || !groupId) throw new AppError(400, "GROUP_CONTEXT_REQUIRED", "Test context requires a course and section.");
      await assertCanGradeGroup(user, courseId, groupId);
      const input = inputSchema.parse(await readJson());
      return core.$transaction(async tx => {
        const attempt = await tx.activityAttempt.findFirst({ where: {
          id: input.attemptId, courseId, groupId, activityId, assessmentMode: "summative",
          lifecycle: { in: ["submitted", "graded"] }, participant: { role: "student" }
        }, select: { id: true, participantId: true, pluginAttemptRef: true } });
        if (!attempt?.pluginAttemptRef) throw new AppError(404, "ATTEMPT_NOT_FOUND", "The submitted attempt was not found.");
        const latest = await tx.activityAttempt.findFirst({
          where: { courseId, groupId, activityId, participantId: attempt.participantId, assessmentMode: "summative", lifecycle: { not: "deleted" } },
          orderBy: { attemptNumber: "desc" }, select: { id: true }
        });
        if (latest?.id !== attempt.id) throw changed();
        const [owner] = await tx.$queryRaw<Array<{ id: string; metadata: unknown }>>`
          SELECT source.id, source.metadata FROM "PluginCodingHomeworkSubmission" s
          JOIN "PluginCodingHomeworkSubmission" source ON source.id=COALESCE(s."sharedSourceId",s.id)
          WHERE s.id=${attempt.pluginAttemptRef} AND s."coreAttemptId"=${attempt.id}
            AND s."activityId"=${activityId} AND s."groupId"=${groupId} AND s.kind='final'
            AND s.status<>'cancelled' AND NOT (s.metadata ? 'deletion')
            AND source."activityId"=s."activityId" AND source."groupId"=s."groupId"
            AND source.status<>'cancelled' AND NOT (source.metadata ? 'deletion')
            AND (s."workspaceId" IS NULL OR EXISTS (
              SELECT 1 FROM "PluginCodingHomeworkWorkspaceMember" m JOIN "PluginCodingHomeworkWorkspace" w ON w.id=m."workspaceId"
              WHERE m.id=s."workspaceMemberId" AND m."participantId"=${attempt.participantId}
                AND m."currentSubmissionId"=s.id AND w.id=s."workspaceId" AND w."currentSubmissionId"=source.id
            ))
          FOR UPDATE OF source`;
        if (!owner) throw changed();
        const previous = testContextFromMetadata(owner.metadata);
        if (previous.revision !== input.revision) throw changed();
        const code = input.code.trim() ? input.code : "";
        if (code === previous.code) return previous;
        const saved = { code, revision: randomUUID() };
        await tx.$executeRaw`UPDATE "PluginCodingHomeworkSubmission"
          SET metadata=jsonb_set(metadata,'{privateTestContext}',${JSON.stringify(saved)}::jsonb), "updatedAt"=NOW() WHERE id=${owner.id}`;
        await tx.courseAuditEvent.create({ data: {
          courseId, actorUserId: user.id, eventType: "homework_test_context_saved", targetType: "ActivityAttempt", targetId: attempt.id,
          previousValue: { revision: previous.revision, hasContext: Boolean(previous.code) },
          nextValue: { revision: saved.revision, hasContext: Boolean(saved.code), handInId: owner.id }
        } });
        return saved;
      }, { isolationLevel: "Serializable" }).catch(error => {
        if ((error as { code?: string }).code === "P2034" || (error as { meta?: { code?: string } }).meta?.code === "40001") throw changed();
        throw error;
      });
    }
  }
};
