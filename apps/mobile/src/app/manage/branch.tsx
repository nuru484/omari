import type { BranchView } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Banner, Button, Field, Loading, Screen } from "../../ui/kit";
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
        <Loading label="Opening" />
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

  return (
    <Screen
      title={branchId ? "Branch" : "Add a branch"}
      onBack={back}
      {...(closed
        ? {}
        : { footer: <Button label="Save" busy={busy} onPress={save} /> })}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {closed ? (
        <Banner
          tone="info"
          text="This branch is closed. It cannot be changed."
        />
      ) : null}
      <Field
        label="Branch name"
        value={name}
        onChangeText={setName}
        error={problem}
        editable={!closed}
        placeholder="Main shop"
        autoCapitalize="words"
        maxLength={120}
      />
      {place.fields}
      {existing && !closed ? (
        <Button
          label="Close this branch"
          tone="danger"
          onPress={() => {
            void close();
          }}
        />
      ) : null}
    </Screen>
  );
}
