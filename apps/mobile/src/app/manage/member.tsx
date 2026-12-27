import {
  type BranchView,
  canManageRole,
  localPhone,
  type MembershipView,
  type StaffView,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { Pressable } from "react-native";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { roleWord, type StaffInput } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Head, Heading } from "../../ui/detail";
import { Avatar } from "../../ui/avatar";
import {
  Ban,
  Camera,
  CircleCheck,
  MessageCircle,
  Phone,
  UserMinus,
} from "../../ui/icons";
import {
  Banner,
  Body,
  Button,
  Group,
  Loading,
  Row,
  Screen,
} from "../../ui/kit";
import {
  LoadProblem,
  StaffFields,
  staffProblem,
  useBusiness,
  useRemote,
  useStepUp,
} from "../../ui/manage";
import { PhotoSheet, PictureSheet } from "../../ui/photo";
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
          <Loading kind="form" label="Opening" />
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
  const [picturing, setPicturing] = useState(false);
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

  const suspended = member.status === "SUSPENDED";
  return (
    <Screen
      quiet
      ground="grey"
      title="Staff"
      onBack={back}
      {...(editable && !stepUp.prompt
        ? {
            footer: <Button label="Save changes" busy={busy} onPress={save} />,
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {stepUp.prompt ?? (
        <>
          <Head
            name={name}
            picture={
              member.photoUrl ? (
                <Pressable
                  accessibilityRole="imagebutton"
                  accessibilityLabel="See the photo large"
                  onPress={() => {
                    setPicturing(true);
                  }}
                  style={({ pressed }) => pressed && { opacity: 0.7 }}
                >
                  <Avatar name={name} photoUrl={member.photoUrl} size={72} />
                </Pressable>
              ) : (
                <Avatar name={name} size={72} />
              )
            }
            title={name}
            subtitle={localPhone(member.phone)}
            badge={
              suspended
                ? { text: "Suspended", tone: "bad" }
                : { text: roleWord(member.role), tone: "good" }
            }
            acts={
              mine
                ? []
                : [
                    {
                      icon: Phone,
                      label: "Call",
                      onPress: () => {
                        Linking.openURL(`tel:${member.phone}`).catch(
                          () => undefined,
                        );
                      },
                    },
                    {
                      icon: MessageCircle,
                      label: "Text",
                      onPress: () => {
                        Linking.openURL(`sms:${member.phone}`).catch(
                          () => undefined,
                        );
                      },
                    },
                  ]
            }
          />
          {!editable ? (
            <>
              <Body muted>
                {mine
                  ? "This is you. Someone else changes your role."
                  : "You cannot change this person."}
              </Body>
              {member.photoUrl ? (
                <PictureSheet
                  title={`${name}'s photo`}
                  open={picturing}
                  path={member.photoUrl}
                  onClose={() => {
                    setPicturing(false);
                  }}
                />
              ) : null}
            </>
          ) : (
            <>
              <Group>
                <Row
                  icon={Camera}
                  title={member.photoUrl ? "Change photo" : "Add a photo"}
                  onPress={() => {
                    setPicturing(true);
                  }}
                />
              </Group>
              <PhotoSheet
                round
                title={`${name}'s photo`}
                open={picturing}
                path={member.photoUrl}
                removeAsk="Their initials show in its place."
                onClose={() => {
                  setPicturing(false);
                }}
                onSend={async (photo) => {
                  await manage.setPhoto(id, photo, member.id);
                  await reload();
                }}
                onRemove={async () => {
                  await manage.removePhoto(id, member.id);
                  await reload();
                }}
              />
              <Heading>Their work</Heading>
              <StaffFields
                branches={branches}
                value={form}
                onChange={setForm}
                {...(business.role === "MANAGER"
                  ? { roles: ["CASHIER", "STOCK_KEEPER"] as const }
                  : {})}
              />
              <Heading>Their access</Heading>
              <Group>
                {suspended ? (
                  <Row
                    icon={CircleCheck}
                    title="Let them work again"
                    onPress={() => {
                      standing("ACTIVE", `${name} can work again.`);
                    }}
                  />
                ) : (
                  <Row
                    icon={Ban}
                    title="Suspend"
                    detail="Stops them until you let them back"
                    onPress={() => {
                      void confirm({
                        title: `Suspend ${name}?`,
                        body: "They cannot sell or sign in to this business until you let them back.",
                        confirm: "Suspend",
                        cancel: "Leave it",
                        tone: "danger",
                      }).then((sure) => {
                        if (sure)
                          standing("SUSPENDED", `${name} is suspended.`);
                      });
                    }}
                  />
                )}
                <Row
                  danger
                  icon={UserMinus}
                  title="Remove from the business"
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
              </Group>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
