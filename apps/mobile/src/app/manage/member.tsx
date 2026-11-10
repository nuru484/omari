import {
  type BranchView,
  canManageRole,
  localPhone,
  type MembershipView,
  type StaffView,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { roleWord, type StaffInput } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Banner, Body, Button, Loading, Screen } from "../../ui/kit";
import {
  LoadProblem,
  StaffFields,
  staffProblem,
  useBusiness,
  useRemote,
  useStepUp,
} from "../../ui/manage";
import { toast } from "../../ui/toast";

const toInput = (member: StaffView): StaffInput => ({
  allBranches: member.allBranches,
  branchIds: member.branchIds,
  name: member.name ?? "",
  // The Owner is never edited here; the form is not shown for them.
  role: member.role === "OWNER" ? "MANAGER" : member.role,
});

/** UI-SPEC 4.1 item 30: one member, with what may be changed about them. */
export default function Member() {
  const { id: memberId } = useLocalSearchParams<{ id: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    async () => ({
      branches: await manage.branches(id),
      member:
        (await manage.staff(id)).find((member) => member.id === memberId) ??
        null,
    }),
    `${id}/${memberId}`,
  );
  const back = () => {
    router.back();
  };
  if (data === null)
    return (
      <Screen title="Staff member" onBack={back}>
        {problem ? (
          <LoadProblem text={problem} onRetry={() => void reload()} />
        ) : (
          <Loading label="Opening" />
        )}
      </Screen>
    );
  if (!data.member || !business)
    return (
      <Screen title="Staff member" onBack={back}>
        <Banner tone="info" text="This person no longer works here." />
      </Screen>
    );
  return (
    <Editor
      branches={data.branches}
      business={business}
      member={data.member}
      reload={reload}
    />
  );
}

function Editor({
  branches,
  business,
  member,
  reload,
}: {
  branches: BranchView[];
  business: MembershipView;
  member: StaffView;
  reload: () => Promise<void>;
}) {
  const id = business.businessId;
  const [form, setForm] = useState<StaffInput>(() => toInput(member));
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const stepUp = useStepUp();
  const back = () => {
    router.back();
  };

  const name = member.name ?? localPhone(member.phone);
  const mine = member.id === business.membershipId;
  const editable = !mine && canManageRole(business.role, member.role);

  /** Runs one change, shows its failure, and reads the member again. */
  const act = (work: () => Promise<void>, done: string, leave = false) => {
    setBusy(true);
    setFailure(undefined);
    stepUp
      .run(work)
      .then(async (finished) => {
        if (!finished) return;
        toast(done);
        if (leave) back();
        else await reload();
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const save = () => {
    const invalid = staffProblem(form);
    setFailure(invalid);
    if (invalid) return;
    act(async () => {
      await manage.updateStaff(id, member.id, {
        ...form,
        name: form.name.trim(),
      });
    }, `${name}'s details are saved.`);
  };
  const standing = (
    status: "ACTIVE" | "REMOVED" | "SUSPENDED",
    done: string,
  ) => {
    act(
      () => manage.setStanding(id, member.id, status),
      done,
      status === "REMOVED",
    );
  };

  return (
    <Screen title={name} subtitle={roleWord(member.role)} onBack={back}>
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {stepUp.prompt ?? (
        <>
          <Body muted>{`${localPhone(member.phone)}. ${
            member.hasPin ? "Has a PIN." : "Has not chosen a PIN yet."
          }${member.status === "SUSPENDED" ? " Suspended." : ""}`}</Body>
          {!editable ? (
            <Banner
              tone="info"
              text={
                mine
                  ? "This is you. Someone else changes your role."
                  : "You cannot change this person."
              }
            />
          ) : (
            <>
              <StaffFields
                branches={branches}
                value={form}
                onChange={setForm}
                {...(business.role === "MANAGER"
                  ? { roles: ["CASHIER", "STOCK_KEEPER"] as const }
                  : {})}
              />
              <Button label="Save changes" busy={busy} onPress={save} />
              <Button
                label="Reset their PIN"
                tone="secondary"
                onPress={() => {
                  void confirm({
                    title: `Reset ${name}'s PIN?`,
                    body: "They choose a new one the next time they sign in.",
                    confirm: "Reset PIN",
                    cancel: "Leave it",
                  }).then((sure) => {
                    if (sure)
                      act(
                        () => manage.resetPin(id, member.id),
                        `${name}'s PIN is reset.`,
                      );
                  });
                }}
              />
              {member.status === "SUSPENDED" ? (
                <Button
                  label="Let them work again"
                  tone="secondary"
                  onPress={() => {
                    standing("ACTIVE", `${name} can work again.`);
                  }}
                />
              ) : (
                <Button
                  label="Suspend"
                  tone="secondary"
                  onPress={() => {
                    void confirm({
                      title: `Suspend ${name}?`,
                      body: "They cannot sell or sign in to this business until you let them back.",
                      confirm: "Suspend",
                      cancel: "Leave it",
                      tone: "danger",
                    }).then((sure) => {
                      if (sure) standing("SUSPENDED", `${name} is suspended.`);
                    });
                  }}
                />
              )}
              <Button
                label="Remove from the business"
                tone="danger"
                onPress={() => {
                  void confirm({
                    title: `Remove ${name}?`,
                    body: "They lose access for good. Their past sales stay in your records.",
                    confirm: "Remove",
                    cancel: "Keep them",
                    tone: "danger",
                  }).then((sure) => {
                    if (sure) standing("REMOVED", `${name} is removed.`);
                  });
                }}
              />
            </>
          )}
        </>
      )}
    </Screen>
  );
}
