CREATE TABLE IF NOT EXISTS "SystemLogEvent" (
  "id" TEXT PRIMARY KEY,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "type" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "systemCode" TEXT,
  "httpStatus" INTEGER,
  "rawDetails" TEXT
);
CREATE INDEX IF NOT EXISTS "SystemLogEvent_occurredAt_id_idx" ON "SystemLogEvent" ("occurredAt", "id");
CREATE INDEX IF NOT EXISTS "SystemLogEvent_type_occurredAt_id_idx" ON "SystemLogEvent" ("type", "occurredAt", "id");
