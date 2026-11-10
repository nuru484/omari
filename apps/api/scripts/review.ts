import { ONBOARDING_STEPS, type OnboardingStep } from "@omari/core";

import { confirmOwnershipTransfer } from "../src/modules/staff";
import {
  approveApplication,
  rejectApplication,
  requestMoreInformation,
  startReview,
} from "../src/modules/verification";
import { opsDb } from "../src/platform/db";

/*
 * Local only. Stands in for the operator console's verification queue until
 * it exists (build plan 1.4): decides the application sent most recently.
 *
 *   npm run review -w @omari/api -- approve
 *   npm run review -w @omari/api -- more SELFIE "The selfie is too dark."
 *   npm run review -w @omari/api -- reject "The card does not match."
 *   npm run review -w @omari/api -- transfer     confirms the newest request to change a business's owner
 */
if (process.env.NODE_ENV === "production")
  throw new Error("The review script never runs in production");

const [decision, ...rest] = process.argv.slice(2);
const say = (text: string) => process.stdout.write(`${text}\n`);

if (decision === "transfer") {
  const transfer = await opsDb.ownershipTransfer.findFirst({
    orderBy: { requestedAt: "desc" },
    select: { business: { select: { name: true } }, businessId: true },
    where: { status: "PENDING" },
  });
  if (transfer) {
    await confirmOwnershipTransfer({ operatorId: null }, transfer.businessId);
    say(`Owner changed: ${transfer.business.name}`);
  } else say("No change of owner is waiting.");
  await opsDb.$disconnect();
  process.exit(0);
}

const business = await opsDb.business.findFirst({
  orderBy: { verificationCase: { submittedAt: "desc" } },
  select: { id: true, name: true, status: true },
  where: { status: { in: ["SUBMITTED", "IN_REVIEW"] } },
});

if (!business) {
  say("No application is waiting for review.");
} else {
  const reviewer = { operatorId: null };
  if (business.status === "SUBMITTED") await startReview(reviewer, business.id);
  if (decision === "approve") {
    await approveApplication(reviewer, business.id);
    say(`Approved: ${business.name}`);
  } else if (decision === "more") {
    const steps = (rest[0] ?? "")
      .split(",")
      .filter((step): step is OnboardingStep =>
        (ONBOARDING_STEPS as readonly string[]).includes(step),
      );
    await requestMoreInformation(reviewer, business.id, {
      message: rest[1] ?? "",
      steps,
    });
    say(`Asked ${business.name} for more: ${steps.join(", ")}`);
  } else if (decision === "reject") {
    await rejectApplication(reviewer, business.id, rest[0] ?? "");
    say(`Not approved: ${business.name}`);
  } else {
    say(
      `In review: ${business.name}. Decide with: approve | more <STEP,STEP> "<message>" | reject "<reason>"`,
    );
  }
}
await opsDb.$disconnect();
