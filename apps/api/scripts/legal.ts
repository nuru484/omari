import { LEGAL_KINDS, newId } from "@omari/core";

import { env } from "../src/platform/config";
import { opsDb } from "../src/platform/db";

/*
 * Publishes a placeholder for the terms and the privacy notice where none
 * has been published, so an application can be sent on a development
 * machine. The real texts come from the client's lawyer and are published
 * in the console (Legal). Never runs in production.
 *
 *   npm run legal -w @omari/api
 */
const say = (text: string) => process.stdout.write(`${text}\n`);
const NAMES = { PRIVACY: "privacy notice", TERMS: "terms" } as const;

if (env.NODE_ENV === "production") {
  say("Refused: publish the lawyer's texts in the console instead.");
  process.exitCode = 1;
} else {
  for (const kind of LEGAL_KINDS) {
    if ((await opsDb.legalDocument.count({ where: { kind } })) > 0) {
      say(`The ${NAMES[kind]} already has a published version.`);
      continue;
    }
    await opsDb.legalDocument.create({
      data: {
        body: `# Draft ${NAMES[kind]}\n\nThis is a placeholder for development. It is not the agreement. The real text comes from the client's lawyer.`,
        id: newId(),
        kind,
        version: "draft-1",
      },
    });
    say(`Published a draft of the ${NAMES[kind]} (draft-1).`);
  }
}
await opsDb.$disconnect();
