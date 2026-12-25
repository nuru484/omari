import { can, localPhone } from "@omari/core";
import { router } from "expo-router";

import { roleWord } from "../../lib/manage";
import {
  local,
  lock,
  session,
  sync,
  useLocal,
  usePerson,
  useShop,
} from "../../lib/runtime";
import { countQueued } from "../../lib/sales";
import { activeStaff } from "../../lib/staff";
import { confirm } from "../../ui/confirm";
import {
  ClipboardCheck,
  Info,
  KeyRound,
  LayoutGrid,
  LogOut,
  QrCode,
  ShieldCheck,
} from "../../ui/icons";
import { Body, Enter, Group, Row, Screen, SectionTitle } from "../../ui/kit";
import { useActsAsSelf, useBusiness } from "../../ui/manage";
import { MANAGE } from "../../ui/menu";
import { space } from "../../ui/theme";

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
      body: `${String(waiting)} ${waiting === 1 ? "sale is" : "sales are"} still only on this phone. Connect to the internet and let Omari sync, then sign out.`,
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
 * Everything that is not done many times a day: running the business, each
 * page shown only to a role that holds it, and the person's own account.
 */
export default function More() {
  const person = usePerson();
  const me = useBusiness();
  const shop = useShop();
  const active = useLocal(activeStaff);
  // The server acts for whoever is signed in. A colleague who took the phone
  // over by their own PIN sells, and is offered nothing that would act as
  // the signed-in person: no managing, no PIN change, no signing out.
  const self = useActsAsSelf();
  const manageable =
    self && me ? MANAGE.filter((item) => can(me.role, item.permission)) : [];
  return (
    <Screen
      title="More"
      {...(active
        ? { subtitle: `${active.name}, ${roleWord(active.role)}` }
        : shop
          ? { subtitle: shop.branch }
          : {})}
    >
      <Enter index={0}>
        <Group>
          <Row
            icon={ShieldCheck}
            title="Switch staff"
            detail="Hand this phone to a colleague. They enter their PIN."
            onPress={lock}
          />
          <Row
            icon={QrCode}
            title="Shop QR"
            detail="Customers scan it to pay you"
            onPress={() => {
              router.push("/shop-qr");
            }}
          />
        </Group>
      </Enter>
      {manageable.length > 0 ? (
        <Enter index={0} style={{ gap: space.md }}>
          <SectionTitle>Manage</SectionTitle>
          <Group>
            {manageable.map((item) => (
              <Row
                key={item.title}
                icon={item.icon}
                tint={item.tint}
                title={item.title}
                detail={item.detail}
                onPress={() => {
                  router.push(item.href);
                }}
              />
            ))}
          </Group>
        </Enter>
      ) : null}

      <Enter index={1} style={{ gap: space.md }}>
        <SectionTitle>Account</SectionTitle>
        {person ? (
          <Body
            muted
          >{`This phone is signed in as ${localPhone(person.phone)}`}</Body>
        ) : null}
        <Group>
          <Row
            icon={Info}
            title="Help"
            detail="How to sell, take mobile money, and whom to call"
            onPress={() => {
              router.push("/help");
            }}
          />
          {self ? (
            <>
              <Row
                icon={KeyRound}
                title="Change my PIN"
                onPress={() => {
                  router.push("/manage/pin");
                }}
              />
              <Row
                title="Close or delete"
                detail="Close the business, or delete your account"
                onPress={() => {
                  router.push("/account");
                }}
              />
              <Row
                icon={LogOut}
                title="Sign out"
                onPress={() => {
                  void signOut();
                }}
              />
            </>
          ) : null}
        </Group>
        {self ? null : (
          <Body muted>
            Managing the business and signing out are for the person signed in.
            Switch staff to hand the phone back to them.
          </Body>
        )}
      </Enter>
      {__DEV__ ? (
        <Enter index={2} style={{ gap: space.md }}>
          <SectionTitle>Build tools</SectionTitle>
          <Group>
            <Row
              icon={ClipboardCheck}
              title="Phone checks"
              detail="Encrypted store, sale rules on this phone, server"
              onPress={() => {
                router.push("/checks");
              }}
            />
            <Row
              icon={LayoutGrid}
              title="Kit reference"
              detail="Every component in every state"
              onPress={() => {
                router.push("/kit");
              }}
            />
          </Group>
        </Enter>
      ) : null}
    </Screen>
  );
}
