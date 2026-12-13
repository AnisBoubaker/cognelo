CREATE TABLE IF NOT EXISTS "StagedTestResult" (
  "runId" TEXT NOT NULL REFERENCES "AiGradingRun"("id") ON DELETE CASCADE,
  "attemptId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  PRIMARY KEY ("runId", "attemptId")
);
