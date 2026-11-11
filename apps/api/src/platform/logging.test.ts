import { describe, expect, it } from "vitest";

import { scrub, scrubEvent, serializeError } from "./logging";

/*
 * Logs and error reports carry no phone numbers, Ghana Card numbers or
 * tokens (design 13.1, build plan 9.1). A database error quotes the call
 * that failed, values and all, so what an error says is scrubbed too.
 */
const PHONE = "+233241234567";
const LOCAL = "0241234567";
const CARD = "GHA-123456789-0";
const TOKEN = "5oa08ttNMN4J6YFSJDbVN3";

const leaked = (text: string) =>
  [PHONE, LOCAL, CARD, TOKEN, "241234567"].filter((one) => text.includes(one));

describe("what is logged", () => {
  it("has numbers, cards and tokens taken out of any text", () => {
    const text = `Invalid \`tx.person.create()\` invocation: { phone: "${PHONE}", alt: "${LOCAL}", card: "${CARD}", payToken: "${TOKEN}" } PrismaClientKnownRequestError`;
    const clean = scrub(text);
    expect(leaked(clean)).toEqual([]);
    // What is not personal stays, so the error can still be read.
    expect(clean).toContain("PrismaClientKnownRequestError");
    expect(clean).toContain("tx.person.create()");
    // Ids stay, so a report can be followed to its request and business.
    const id = "01a1c9b6-6784-7b2c-9995-4ce6603386f2";
    expect(scrub(`business ${id}`)).toBe(`business ${id}`);
  });

  it("scrubs an error's message and stack before it is written", () => {
    const error = new Error(`unique constraint on phone ${PHONE}`);
    const written = JSON.stringify(serializeError(error));
    expect(leaked(written)).toEqual([]);
    expect(written).toContain("unique constraint on phone");
  });

  it("scrubs what goes to the error tracker", () => {
    const event = scrubEvent({
      exception: { values: [{ type: "Error", value: `no card ${CARD}` }] },
      extra: { payer: LOCAL },
      message: `sent to ${PHONE}`,
    });
    expect(leaked(JSON.stringify(event))).toEqual([]);
  });
});
