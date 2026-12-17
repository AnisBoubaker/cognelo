BEGIN;

CREATE TABLE IF NOT EXISTS "ActivityBankGrant" (
  "bankId" TEXT NOT NULL REFERENCES "ActivityBank"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "revision" TEXT NOT NULL,
  "canEdit" BOOLEAN NOT NULL DEFAULT false,
  "canCreate" BOOLEAN NOT NULL DEFAULT false,
  "canDelete" BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY ("bankId", "userId"),
  CHECK ("canEdit" OR (NOT "canCreate" AND NOT "canDelete"))
);
CREATE INDEX IF NOT EXISTS "ActivityBankGrant_userId_idx" ON "ActivityBankGrant"("userId");

CREATE TABLE IF NOT EXISTS "ActivityBankEvent" (
  "id" TEXT PRIMARY KEY,
  "bankId" TEXT NOT NULL REFERENCES "ActivityBank"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ActivityBankEvent_bankId_createdAt_id_idx" ON "ActivityBankEvent"("bankId", "createdAt", "id");

COMMIT;
