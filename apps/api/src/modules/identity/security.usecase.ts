import type { SignInSecurity } from "@omari/core";

import type { PersonSession } from "./require-person";

import { writeAudit } from "../../platform/audit";
import { appDb } from "../../platform/db";

/** What this person has chosen to be asked for when signing in. */
export const signInSecurity = (personId: string): Promise<SignInSecurity> =>
  appDb.person.findUniqueOrThrow({
    select: { codeOnNewBrowser: true },
    where: { id: personId },
  });

/**
 * Turns the code for a new browser on or off. Turning it off is a sensitive
 * change: the route asks for a fresh code first.
 */
export const changeSignInSecurity = (
  session: PersonSession,
  { codeOnNewBrowser }: SignInSecurity,
): Promise<void> =>
  appDb.$transaction(async (tx) => {
    await tx.person.update({
      data: { codeOnNewBrowser },
      where: { id: session.personId },
    });
    await writeAudit(tx, {
      action: codeOnNewBrowser
        ? "person.new_browser_code_on"
        : "person.new_browser_code_off",
      actor: { id: session.personId, type: "PERSON" },
      realm: session.via,
      resource: { id: session.personId, type: "person" },
    });
  });
