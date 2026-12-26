import { type BranchView, mapLink } from "@omari/core";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Ban, MapPin, Pencil, Store } from "../../ui/icons";
import { Facts, Head } from "../../ui/detail";
import { Banner, Button, Field, Loading, Screen, Row } from "../../ui/kit";
import { useBusiness, useRemote } from "../../ui/manage";
import { usePlace } from "../../ui/place";
import { toast } from "../../ui/toast";

/** UI-SPEC 4.1 item 33: add or change a branch, or close it, with why not when it cannot be. */
export default function BranchForm() {
  const { id: branchId } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data: branches } = useRemote(() => manage.branches(id), id);
  const existing = branches?.find((branch) => branch.id === branchId) ?? null;
  if (branchId && branches === null)
    return (
      <Screen
        title="Branch"
        onBack={() => {
          router.back();
        }}
      >
        <Loading kind="form" label="Opening" />
      </Screen>
    );
  return <Editor businessId={id} existing={existing} />;
}

function Editor({
  businessId: id,
  existing,
}: {
  businessId: string;
  existing: BranchView | null;
}) {
  const branchId = existing?.id;
  const [name, setName] = useState(existing?.name ?? "");
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const back = () => {
    router.back();
  };
  const closed = existing?.status === "CLOSED";
  const place = usePlace(existing, !closed);

  const save = () => {
    const named = name.trim().length >= 2;
    setProblem(named ? undefined : "Give the branch a name.");
    const where = place.read();
    if (!named || !where) return;
    setBusy(true);
    setFailure(undefined);
    manage
      .saveBranch(id, { ...where, name: name.trim() }, branchId)
      .then(
        () => {
          toast(branchId ? "Branch saved." : "Branch added.");
          back();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const close = async () => {
    if (!existing) return;
    const sure = await confirm({
      title: `Close ${existing.name}?`,
      body: "A closed branch cannot sell or hold stock, and stays closed.",
      confirm: "Close branch",
      cancel: "Keep it open",
      tone: "danger",
    });
    if (!sure) return;
    setFailure(undefined);
    try {
      await manage.closeBranch(id, existing.id);
      toast(`${existing.name} is closed.`);
      back();
    } catch (error) {
      setFailure(
        failureCode(error) === "BRANCH_IN_USE"
          ? "This branch cannot be closed yet. Move its stock, remove its phones, and keep at least one other branch open."
          : failureText(error),
      );
    }
  };

  // One that exists is read first, and changed only when asked.
  if (existing && !editing)
    return (
      <Screen quiet ground="grey" title="Branch" onBack={back}>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Head
          icon={Store}
          title={existing.name}
          badge={
            closed
              ? { text: "Closed", tone: "bad" }
              : { text: "Open", tone: "good" }
          }
          acts={[
            ...(existing.point
              ? [
                  {
                    icon: MapPin,
                    label: "Map",
                    onPress: () => {
                      if (existing.point)
                        void Linking.openURL(mapLink(existing.point));
                    },
                  },
                ]
              : []),
            ...(closed
              ? []
              : [
                  {
                    icon: Pencil,
                    label: "Edit",
                    onPress: () => {
                      setEditing(true);
                    },
                  },
                ]),
          ]}
        />
        <Facts
          rows={[
            ["Where it is", existing.location ?? "Not said yet"],
            ["GhanaPost address", existing.digitalAddress ?? "Not added"],
            ["On the map", existing.point ? "Yes" : "Not yet"],
          ]}
        />
        {closed ? null : (
          <Row
            danger
            icon={Ban}
            title="Close this branch"
            detail="It stops selling, for good"
            onPress={() => {
              void close();
            }}
          />
        )}
      </Screen>
    );

  return (
    <Screen
      title={existing ? "Edit branch" : "Add a branch"}
      {...(existing ? { subtitle: existing.name } : {})}
      onBack={
        existing
          ? () => {
              setEditing(false);
            }
          : back
      }
      footer={<Button label="Save" busy={busy} onPress={save} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Field
        label="Branch name"
        value={name}
        onChangeText={setName}
        error={problem}
        placeholder="Main shop"
        autoCapitalize="words"
        maxLength={120}
      />
      {place.fields}
    </Screen>
  );
}
