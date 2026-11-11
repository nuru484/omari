import { checkCredit } from "../src/modules/customers";
import { checkLedger } from "../src/modules/stock";
import { appDb, opsDb } from "../src/platform/db";
import { openField } from "../src/platform/field-crypto";

/*
 * The part of a restore rehearsal that needs the application: run by
 * restore-check.sh against the database it restored. The books must add
 * up exactly as they did, and the key in this environment must open what
 * the backup holds sealed.
 */
const say = (text: string) => process.stdout.write(`${text}\n`);

const [stock, credit] = [await checkLedger(opsDb), await checkCredit(opsDb)];
say(
  `Stock positions that do not equal their movements: ${String(stock)}. Credit balances that do not equal their entries: ${String(credit)}.`,
);

const sealed = await opsDb.verificationCase.findFirst({
  select: { businessId: true, ghanaCardEnc: true },
  where: { ghanaCardEnc: { not: null } },
});
let opened = true;
if (sealed?.ghanaCardEnc)
  try {
    openField(sealed.ghanaCardEnc, sealed.businessId);
    say("FIELD_ENCRYPTION_KEY opens a sealed Ghana Card number.");
  } catch {
    opened = false;
    say("FIELD_ENCRYPTION_KEY does not open what the backup holds sealed.");
  }
else say("The backup holds no sealed Ghana Card number to try the key on.");

await Promise.all([opsDb.$disconnect(), appDb.$disconnect()]);
process.exit(stock === 0 && credit === 0 && opened ? 0 : 1);
