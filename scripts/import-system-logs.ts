import { createInterface } from "node:readline";
import { Prisma, prisma } from "@cognelo/db";
import type { SystemLogEvent } from "@cognelo/contracts";
import { parseSystemJournal } from "../packages/core/src/system-log-journal";
import { systemLogRow } from "../packages/core/src/system-log-events";

async function main() {
  const [flag, unit] = process.argv.slice(2);
  if (flag !== "--unit" || !/^[\w@.-]+\.service$/.test(unit ?? "")) throw new Error("Specify --unit and the instance API service.");
  if (!/^[a-f0-9]{64}$/i.test(process.env.EMAIL_CREDENTIALS_ENCRYPTION_KEY ?? "")) throw new Error("Configure the instance encryption key before importing raw details.");
  let imported = 0;
  const batch = new Map<string, { event: SystemLogEvent; raw: string }>();
  async function flush() {
    if (!batch.size) return;
    const rows = [...batch.values()].map(({ event, raw }) => {
      const row = systemLogRow(event, raw);
      return Prisma.sql`(${row.id}, ${row.occurredAt}, ${row.type}, ${row.code}, ${row.systemCode}, ${row.httpStatus}, ${row.rawDetails})`;
    });
    imported += await prisma.$executeRaw`INSERT INTO "SystemLogEvent" ("id","occurredAt","type","code","systemCode","httpStatus","rawDetails")
      VALUES ${Prisma.join(rows)} ON CONFLICT ("id") DO UPDATE SET "rawDetails" = EXCLUDED."rawDetails"
      WHERE "SystemLogEvent"."rawDetails" IS NULL AND EXCLUDED."rawDetails" IS NOT NULL`;
    batch.clear();
  }
  for await (const entry of parseSystemJournal(createInterface({ input: process.stdin, crlfDelay: Infinity }), unit)) {
    batch.set(entry.event.id, entry);
    if (batch.size >= 100) await flush();
  }
  await flush();
  console.log(`Imported or restored ${imported} system events.`);
}
main().catch(() => { console.error("System log import failed. Verify the unit, journal JSON, migration and instance encryption key."); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
