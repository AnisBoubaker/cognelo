CREATE TABLE IF NOT EXISTS "ActivityIpObservation" (
  "id" TEXT NOT NULL,
  "groupActivityId" TEXT NOT NULL,
  "participantId" TEXT NOT NULL,
  "address" VARCHAR(45) NOT NULL,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityIpObservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ActivityIpObservation_groupActivityId_fkey" FOREIGN KEY ("groupActivityId") REFERENCES "CourseGroupActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ActivityIpObservation_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "CourseGroupParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ActivityIpObservation_groupActivityId_participantId_address_key" ON "ActivityIpObservation"("groupActivityId", "participantId", "address");
CREATE INDEX IF NOT EXISTS "ActivityIpObservation_participantId_idx" ON "ActivityIpObservation"("participantId");
