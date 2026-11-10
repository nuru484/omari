import { zOperatorCreate } from "@omari/core";

import { createOperatorRow } from "../src/modules/console";
import { opsDb } from "../src/platform/db";

/*
 * Makes the console's first operator, an Administrator, and prints the
 * one-time link that lets them choose a password. After that, operators are
 * made in the console itself. Run once per environment by whoever holds the
 * database:
 *
 *   npm run operator -w @omari/api -- ama@example.com "Ama Owusu"
 */
const say = (text: string) => process.stdout.write(`${text}\n`);
const [email, name] = process.argv.slice(2);
const parsed = zOperatorCreate
  .omit({ roleId: true })
  .safeParse({ email, name });

if (!parsed.success) {
  say('Usage: npm run operator -w @omari/api -- <email> "<name>"');
  process.exitCode = 1;
} else {
  const role = await opsDb.operatorRole.findFirstOrThrow({
    where: { system: true },
  });
  const existing = await opsDb.operator.count({
    where: { email: parsed.data.email },
  });
  if (existing > 0) {
    say(`${parsed.data.email} is already an operator.`);
    process.exitCode = 1;
  } else {
    const { setupToken } = await createOperatorRow(opsDb, {
      ...parsed.data,
      roleId: role.id,
    });
    const base = process.env.CONSOLE_URL ?? "http://localhost:3000/console";
    say(`Operator made: ${parsed.data.name}, ${role.name}.`);
    say("They choose a password here, within seven days:");
    say(`${base}/setup?token=${setupToken}`);
  }
}
await opsDb.$disconnect();
