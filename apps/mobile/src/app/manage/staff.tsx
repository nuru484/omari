import { localPhone } from "@omari/core";
import { router } from "expo-router";

import { roleWord } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import {
  Button,
  Empty,
  Loading,
  Row,
  Screen,
  SectionTitle,
  Group,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/** UI-SPEC 4.1 item 28: who works here, and the invitations still open. */
export default function Staff() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    async () => ({
      invitations: await manage.invitations(id),
      staff: await manage.staff(id),
    }),
    id,
    { keep: "staff" },
  );

  return (
    <Screen
      title="Staff"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      footer={
        <Button
          label="Invite someone"
          onPress={() => {
            router.push("/manage/invite");
          }}
        />
      }
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your staff" />
        )
      ) : (
        <>
          {data.staff.length <= 1 ? (
            <Empty text="Nobody else works here yet." />
          ) : null}
          <Group>
            {data.staff.map((member) => (
              <Row
                key={member.id}
                dot
                picture={member.photoUrl}
                title={member.name ?? localPhone(member.phone)}
                detail={roleWord(member.role)}
                {...(member.status === "SUSPENDED"
                  ? { endNote: "Suspended", endTone: "bad" }
                  : {})}
                onPress={() => {
                  router.push(`/manage/member?id=${member.id}`);
                }}
              />
            ))}
          </Group>
          {data.invitations.length > 0 ? (
            <>
              <SectionTitle>Invited, not joined yet</SectionTitle>
            </>
          ) : null}
          <Group>
            {data.invitations.map((offer) => (
              <Row
                key={offer.id}
                title={offer.name}
                detail={`${roleWord(offer.role)}. ${localPhone(offer.phone)}`}
                onPress={() => {
                  void confirm({
                    title: `Take back ${offer.name}'s invitation?`,
                    body: "They will not be able to join with it.",
                    confirm: "Take it back",
                    cancel: "Leave it",
                    tone: "danger",
                  }).then(async (sure) => {
                    if (!sure) return;
                    await manage.cancelInvitation(id, offer.id);
                    await reload();
                  });
                }}
              />
            ))}
          </Group>
        </>
      )}
    </Screen>
  );
}
