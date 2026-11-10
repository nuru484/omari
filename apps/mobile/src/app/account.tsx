import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../lib/auth-form";
import {
  manage,
  refreshMemberships,
  session,
  useMemberships,
} from "../lib/runtime";
import { confirm } from "../ui/confirm";
import { Banner, Body, Button, Screen, SectionTitle } from "../ui/kit";
import { useBusiness, useStepUp } from "../ui/manage";

/**
 * UI-SPEC 4.1 item 37: close the business, or withdraw its application, and
 * delete the account. Each says what stops and what is kept, asks once more,
 * and needs a fresh code. Neither can be undone.
 */
export default function CloseOrDelete() {
  const memberships = useMemberships() ?? [];
  const business = useBusiness();
  const stepUp = useStepUp();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState<"close" | "delete" | null>(null);
  const [closed, setClosed] = useState<null | string>(null);

  const owned = business?.role === "OWNER" ? business : null;
  const trading = owned?.status === "APPROVED";
  // A suspended business is Omari's to release first; a declined one is over.
  const closable =
    owned !== null &&
    !["CLOSED", "REJECTED", "SUSPENDED"].includes(owned.status);
  const ownsOpen = memberships.some(
    (m) =>
      m.role === "OWNER" &&
      (m.status === "APPROVED" || m.status === "SUSPENDED"),
  );

  const run = (kind: "close" | "delete", change: () => Promise<void>) => {
    setBusy(kind);
    setFailure(undefined);
    stepUp
      .run(change)
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const close = async () => {
    if (!owned) return;
    const sure = await confirm({
      title: trading
        ? `Close ${owned.name} for good?`
        : "Withdraw this application?",
      body: trading
        ? "Selling and payments stop on every phone, and your staff lose access. This cannot be undone."
        : "Omari stops reviewing it. You can start a new application later.",
      confirm: trading ? "Close the business" : "Withdraw",
      cancel: "Keep it",
    });
    if (!sure) return;
    run("close", async () => {
      await manage.closeBusiness(owned.businessId);
      setClosed(owned.name);
      await refreshMemberships();
    });
  };

  const remove = async () => {
    const sure = await confirm({
      title: "Delete your Omari account?",
      body: "You are signed out everywhere and leave every business you work for. This cannot be undone.",
      confirm: "Delete my account",
      cancel: "Keep my account",
    });
    if (!sure) return;
    run("delete", async () => {
      await manage.deleteAccount();
      // The server has ended every session; the phone forgets its own.
      await session.signOut();
    });
  };

  return (
    <Screen
      title="Close or delete"
      onBack={() => {
        router.back();
      }}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {stepUp.prompt ?? (
        <>
          {closed ? <Banner tone="info" text={`${closed} is closed.`} /> : null}
          {closable ? (
            <>
              <SectionTitle>
                {trading ? `Close ${owned.name}` : "Withdraw your application"}
              </SectionTitle>
              <Body>
                {trading
                  ? "Closing stops selling and payments on every phone at once. Staff lose access and their phones are removed from the business."
                  : "Withdrawing ends the review of your application."}
              </Body>
              <Body muted>
                Omari keeps the records of sales, payments and stock, the
                documents you gave us and the history of changes for as long as
                the law requires. They are used for nothing else, and you can
                ask Omari for a copy.
              </Body>
              <Button
                label={trading ? "Close the business" : "Withdraw application"}
                tone="secondary"
                busy={busy === "close"}
                onPress={() => {
                  void close();
                }}
              />
            </>
          ) : null}

          <SectionTitle>Delete your account</SectionTitle>
          <Body>
            Your password is removed, you are signed out on every phone and
            browser, and you leave every business you work for.
          </Body>
          <Body muted>
            Your number stays on the sales and records you made, because those
            records must be kept. You can sign up again later with the same
            number, as a new account.
          </Body>
          <Button
            label="Delete my account"
            tone="secondary"
            busy={busy === "delete"}
            {...(ownsOpen
              ? {
                  disabledReason:
                    "You own a business that is still open. Close it or hand it to a new owner first.",
                }
              : {})}
            onPress={() => {
              void remove();
            }}
          />
        </>
      )}
    </Screen>
  );
}
