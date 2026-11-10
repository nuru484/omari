import type { OtpSent } from "@omari/core";

import type { PersonSession } from "./require-person";

import { writeAudit } from "../../platform/audit";
import { hashToken } from "../../platform/auth";
import { appDb } from "../../platform/db";
import { checkOtp, issueOtp, otpError } from "./otp";

/** Texts the signed-in person a code to confirm a sensitive action. */
export const requestStepUp = (session: PersonSession): Promise<OtpSent> =>
  issueOtp({
    clientHash: hashToken(session.sessionId),
    phone: session.phone,
    purpose: "STEP_UP",
  });

/** Marks this session, and no other, as having just confirmed a code. */
export async function verifyStepUp(
  session: PersonSession,
  code: string,
): Promise<void> {
  const verdict = await appDb.$transaction(async (tx) => {
    const checked = await checkOtp(tx, session.phone, "STEP_UP", code);
    if (checked !== "OK") return checked;
    const change = {
      data: { steppedUpAt: new Date() },
      where: { id: session.sessionId },
    };
    if (session.via === "APP") await tx.deviceSession.update(change);
    else await tx.webSession.update(change);
    await writeAudit(tx, {
      action: "person.stepped_up",
      actor: { id: session.personId, type: "PERSON" },
      realm: session.via,
      resource: { id: session.sessionId, type: "session" },
    });
    return checked;
  });
  if (verdict !== "OK") throw otpError(verdict);
}
