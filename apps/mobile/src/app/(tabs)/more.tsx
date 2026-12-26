import { can, localPhone } from "@omari/core";
import { router } from "expo-router";

import { roleWord } from "../../lib/manage";
import { local, session, sync, useLocal, usePerson } from "../../lib/runtime";
import { countQueued } from "../../lib/sales";
import { activeStaff } from "../../lib/staff";
import { confirm } from "../../ui/confirm";
import { CircleX, LifeBuoy, Lock, LogOut } from "../../ui/icons";
import { Enter, Group, Row, Screen } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { MANAGE } from "../../ui/menu";

/**
 * Signing out is refused while anything waits on this phone (design 7.10):
 * a sale the cashier saw complete must reach the server first.
 */
async function signOut() {
  await sync();
  const waiting = await local(countQueued);
  if (waiting > 0) {
    await confirm({
      title: "Sync before you sign out",
      body: `${String(waiting)} ${waiting === 1 ? "sale is" : "sales are"} still only on this phone. Connect to the internet first.`,
      confirm: "OK",
      cancel: "Close",
    });
    return;
  }
  const sure = await confirm({
    title: "Sign out of Omari?",
    body: "You will need your phone number and password to sign in again.",
    confirm: "Sign out",
    cancel: "Stay signed in",
  });
  if (sure) await session.signOut();
}

/**
 * Running the business, each line shown only to a role that holds it, then
 * help and the person's own account.
 */
export default function More() {
  const person = usePerson();
  const me = useBusiness();
  const name = useLocal(activeStaff)?.name ?? me?.myName;
  const phone = person ? localPhone(person.phone) : "";
  const manageable = me
    ? MANAGE.filter((item) => can(me.role, item.permission))
    : [];
  return (
    <Screen
      title={name ?? phone}
      {...(me ? { subtitle: roleWord(me.role) } : {})}
    >
      {manageable.length > 0 ? (
        <Enter index={0}>
          <Group>
            {manageable.map((item) => (
              <Row
                key={item.title}
                icon={item.icon}
                tint={item.tint}
                title={item.title}
                onPress={() => {
                  router.push(item.href);
                }}
              />
            ))}
          </Group>
        </Enter>
      ) : null}
      <Enter index={1}>
        <Group>
          <Row
            icon={LifeBuoy}
            title="Support"
            onPress={() => {
              router.push("/support");
            }}
          />
          <Row
            icon={Lock}
            title="Change PIN"
            onPress={() => {
              router.push("/manage/pin");
            }}
          />
          <Row
            icon={LogOut}
            title="Sign out"
            onPress={() => {
              void signOut();
            }}
          />
          <Row
            icon={CircleX}
            title={
              me?.role === "OWNER" ? "Close or delete" : "Delete my account"
            }
            onPress={() => {
              router.push("/account");
            }}
          />
        </Group>
      </Enter>
    </Screen>
  );
}
