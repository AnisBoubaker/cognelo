BEGIN;

DO $$ BEGIN
  CREATE TYPE "ActivityAccessEventType" AS ENUM ('activity_opened', 'activity_access_blocked', 'seb_activated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE "ActivityAccessDenialReason" AS ENUM ('unavailable', 'hidden', 'closed', 'seb_required', 'seb_rejected', 'denied');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ActivityAccessEvent" (
  "id" TEXT NOT NULL,
  "groupActivityId" TEXT NOT NULL,
  "participantId" TEXT NOT NULL,
  "entryId" UUID NOT NULL,
  "type" "ActivityAccessEventType" NOT NULL,
  "denialReason" "ActivityAccessDenialReason",
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityAccessEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ActivityAccessEvent_groupActivityId_fkey" FOREIGN KEY ("groupActivityId") REFERENCES "CourseGroupActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ActivityAccessEvent_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "CourseGroupParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ActivityAccessEvent_entry_key" ON "ActivityAccessEvent"("groupActivityId", "participantId", "entryId", "type");
CREATE INDEX IF NOT EXISTS "ActivityAccessEvent_groupActivityId_occurredAt_id_idx" ON "ActivityAccessEvent"("groupActivityId", "occurredAt", "id");
CREATE INDEX IF NOT EXISTS "ActivityAccessEvent_participantId_idx" ON "ActivityAccessEvent"("participantId");

COMMIT;
