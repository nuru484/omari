import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

import { signUssd } from "../src/modules/ussd/infra/memory-gateway";
import { env } from "../src/platform/config";

/*
 * A feature phone on the command line: dials the shared USSD code against
 * the API on this machine through the memory gateway, shows each screen
 * and sends what you type. For walking the menu before a real gateway
 * exists. Never runs in production.
 *
 *   npm run ussd -w @omari/api -- 0241234567 [MTN|TELECEL|AT]
 *
 * The API must be running. The payment prompt is sent by the worker a few
 * seconds after the session ends (npm run start:worker), to the number given.
 */
const say = (text: string) => process.stdout.write(`${text}\n`);
const [msisdn = "0241234567", network = "MTN"] = process.argv.slice(2);
const secret = env.MEMORY_PROVIDER_SECRET;

if (env.NODE_ENV === "production" || !secret) {
  say("Refused: the memory gateway exists only where no real money moves.");
  process.exitCode = 1;
} else {
  const sessionId = randomUUID();
  const keypad = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const send = async (input: string, isNew: boolean) => {
    const body = JSON.stringify({ input, isNew, msisdn, network, sessionId });
    const response = await fetch(
      `http://127.0.0.1:${String(env.PORT)}/v1/ussd/memory`,
      {
        body,
        headers: {
          "Content-Type": "application/json",
          "X-Omari-Signature": signUssd(secret, body),
        },
        method: "POST",
      },
    );
    if (!response.ok)
      throw new Error(`the API answered ${String(response.status)}`);
    return (await response.json()) as { end: boolean; message: string };
  };
  // Typed lines as they come, whether from a keyboard or a pipe.
  const typed = keypad[Symbol.asyncIterator]();
  try {
    let screen = await send("", true);
    for (;;) {
      say(`\n${screen.message}\n(${String(screen.message.length)} characters)`);
      if (screen.end) break;
      process.stdout.write("> ");
      const line = await typed.next();
      if (line.done) break;
      screen = await send(line.value.trim(), false);
    }
    say("\nSession ended.");
  } catch (error) {
    say(
      `Could not dial: ${error instanceof Error ? error.message : "unknown"}. Is the API running?`,
    );
    process.exitCode = 1;
  } finally {
    keypad.close();
  }
}
