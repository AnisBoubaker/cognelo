CREATE TABLE IF NOT EXISTS "ActivityEvaluationFlagDecision" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "submissionKey" TEXT NOT NULL,
  "decision" TEXT NOT NULL CHECK ("decision" IN ('flagged', 'not_flagged', 'automatic')),
  "reason" TEXT NOT NULL,
  "automaticSnapshot" JSONB NOT NULL DEFAULT '[]',
  "version" INTEGER NOT NULL DEFAULT 1,
  "actorUserId" TEXT,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityEvaluationFlagDecision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ActivityEvaluationFlagDecision_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "ActivityAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ActivityEvaluationFlagDecision_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ActivityEvaluationFlagDecision_attemptId_kind_submissionKey_key" ON "ActivityEvaluationFlagDecision"("attemptId", "kind", "submissionKey");
CREATE INDEX IF NOT EXISTS "ActivityEvaluationFlagDecision_actorUserId_idx" ON "ActivityEvaluationFlagDecision"("actorUserId");
