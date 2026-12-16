BEGIN;

CREATE TABLE IF NOT EXISTS "SebQuitPolicy" (
  "activityId" TEXT PRIMARY KEY REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "revision" TEXT NOT NULL,
  "sharedHash" TEXT,
  "individualLength" INTEGER,
  "includeSymbols" BOOLEAN NOT NULL DEFAULT false,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  CHECK ("individualLength" IS NULL OR ("individualLength" BETWEEN 6 AND 32 AND "sharedHash" IS NULL))
);

CREATE TABLE IF NOT EXISTS "SebQuitPassword" (
  "activityId" TEXT NOT NULL REFERENCES "SebQuitPolicy"("activityId") ON DELETE CASCADE ON UPDATE CASCADE,
  "participantId" TEXT NOT NULL REFERENCES "CourseGroupParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "encrypted" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "revision" TEXT NOT NULL,
  PRIMARY KEY ("activityId", "participantId")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SebQuitPassword_activityId_passwordHash_key" ON "SebQuitPassword"("activityId", "passwordHash");
CREATE INDEX IF NOT EXISTS "SebQuitPassword_participantId_idx" ON "SebQuitPassword"("participantId");

COMMIT;
