import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../lib/auth-form";
import {
  API_URL,
  manage,
  refreshMemberships,
  session,
  useMemberships,
} from "../lib/runtime";
import { confirm } from "../ui/confirm";
import { Download } from "../ui/icons";
import { Banner, Body, Button, Screen, SectionTitle } from "../ui/kit";
import { useBusiness, useStepUp } from "../ui/manage";

/**
 * UI-SPEC 4.1 item 37: close the business, and delete the account. An owner
 * is offered their records first. Each is asked once more and needs a fresh
 * code; neither closing nor deleting can be undone.
 */
export default function CloseOrDelete() {
  const memberships = useMemberships() ?? [];
  const business = useBusiness();
  const stepUp = useStepUp();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState<"close" | "delete" | "export" | null>(null);
  const [closed, setClosed] = useState<null | string>(null);

  const owned = business?.role === "OWNER" ? business : null;
  // A suspended business is Omari's to release first; a declined one is over.
  const closable =
    owned !== null &&
    !["CLOSED", "REJECTED", "SUSPENDED"].includes(owned.status);
  const ownsOpen = memberships.some(
    (m) => m.role === "OWNER" && !["CLOSED", "REJECTED"].includes(m.status),
  );

  const run = (
    kind: "close" | "delete" | "export",
    change: () => Promise<void>,
  ) => {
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
      title: `Close ${owned.name} for good?`,
      body: "Selling and payments stop on every phone, and your staff lose access. This cannot be undone.",
      confirm: "Close the business",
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
      body: "Your number stays only on the sales you made, which must be kept. This cannot be undone.",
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

  const download = () => {
    if (!owned) return;
    run("export", async () => {
      const { path } = await manage.exportRecords(owned.businessId);
      await Linking.openURL(`${API_URL}${path}`);
    });
  };

  return (
    <Screen
      ground="grey"
      title={owned ? "Close or delete" : "Delete my account"}
      onBack={() => {
        router.back();
      }}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {stepUp.prompt ?? (
        <>
          {closed ? <Banner tone="info" text={`${closed} is closed.`} /> : null}
          {owned ? (
            <Button
              icon={Download}
              label="Download my records"
              busy={busy === "export"}
              onPress={download}
            />
          ) : null}
          {closable ? (
            <>
              <SectionTitle>{`Close ${owned.name}`}</SectionTitle>
              <Body muted>Selling stops and staff lose access, for good.</Body>
              <Button
                label="Close the business"
                tone="secondary"
                busy={busy === "close"}
                onPress={() => {
                  void close();
                }}
              />
            </>
          ) : null}
          <SectionTitle>Delete my account</SectionTitle>
          <Body muted>You are signed out everywhere, for good.</Body>
          <Button
            label="Delete my account"
            tone="danger"
            busy={busy === "delete"}
            {...(ownsOpen
              ? { disabledReason: "Close your business first." }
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
