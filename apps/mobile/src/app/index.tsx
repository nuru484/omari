import { can, localPhone, mayOpenReport, type Permission } from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { type Href, router } from "expo-router";
import { View } from "react-native";

import { roleWord } from "../lib/manage";
import { placeFor, verifyNotice } from "../lib/onboarding";
import {
  local,
  lock,
  session,
  sync,
  useLocal,
  useMemberships,
  usePerson,
  useRelease,
  useShop,
  useSync,
} from "../lib/runtime";
import { activeStaff } from "../lib/staff";
import { confirm } from "../ui/confirm";
import {
  type LucideIcon,
  Boxes,
  ChartColumn,
  Coins,
  HandCoins,
  KeyRound,
  Landmark,
  MessageSquare,
  Package,
  Smartphone,
  Store,
  TriangleAlert,
  UserCog,
  Users,
  Wallet,
  Banknote,
  ClipboardCheck,
  Info,
  LayoutGrid,
  LogOut,
  QrCode,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
} from "../ui/icons";
import {
  attentionSales,
  countQueued,
  listVariants,
  unsyncedTooLong,
} from "../lib/sales";
import { receiptsUnsent } from "../lib/sync";
import {
  Banner,
  Body,
  Button,
  Enter,
  Group,
  Row,
  Screen,
  SectionTitle,
  Tile,
} from "../ui/kit";
import { useActsAsSelf } from "../ui/manage";
import { space } from "../ui/theme";
import { Today } from "../ui/today";

/** "Up to date", "3 waiting to sync" or "Offline": always in words (UI-SPEC 2.1). */
function syncLine(
  online: boolean,
  state: { error: string | null; running: boolean; waiting: number },
): string {
  if (state.waiting > 0)
    return `${String(state.waiting)} waiting to sync${online ? "" : ". Offline"}`;
  if (!online || state.error === "OFFLINE") return "Offline";
  if (state.running) return "Syncing";
  return state.error ? "Could not sync. Pull down to try again." : "Up to date";
}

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

/** What a member may manage, each shown only to a role that holds its permission. */
const MANAGE: {
  detail: string;
  href: Href;
  icon: LucideIcon;
  permission: Permission;
  title: string;
}[] = [
  {
    detail: "Add what you sell, set prices and barcodes",
    href: "/manage/products",
    permission: "catalogue.manage",
    icon: Package,
    title: "Products",
  },
  {
    detail: "What is on hand and what is low; receive and adjust",
    href: "/manage/stock",
    permission: "stock.view",
    icon: Boxes,
    title: "Stock",
  },
  {
    detail: "The people who buy from you; add one with no internet",
    href: "/manage/customers",
    permission: "customer.view",
    icon: Users,
    title: "Customers",
  },
  {
    detail: "The day, sales, stock and credit, to read, print or share",
    href: "/manage/reports",
    permission: "report.view_operational",
    icon: ChartColumn,
    title: "Reports",
  },
  {
    detail: "Rent, wages, transport and what else the business spends",
    href: "/manage/expenses",
    permission: "expense.record",
    icon: HandCoins,
    title: "Expenses",
  },
  {
    detail: "News and offers by text, to customers who agreed",
    href: "/manage/messages",
    permission: "campaign.manage",
    icon: MessageSquare,
    title: "Messages to customers",
  },
  {
    detail: "What you have left for text messages to customers",
    href: "/manage/sms-credits",
    permission: "campaign.manage",
    icon: Coins,
    title: "SMS credits",
  },
  {
    detail: "Invite people, change what they can do, reset a PIN",
    href: "/manage/staff",
    permission: "staff.manage",
    icon: UserCog,
    title: "Staff",
  },
  {
    detail: "Approve, rename or remove a phone",
    href: "/manage/devices",
    permission: "device.manage",
    icon: Smartphone,
    title: "Phones",
  },
  {
    detail: "Where your mobile money is paid out",
    href: "/manage/wallet",
    permission: "settings.business",
    icon: Wallet,
    title: "Payout wallet",
  },
  {
    detail: "What has reached your wallet, and what is on its way",
    href: "/manage/payouts",
    permission: "report.view_financial",
    icon: Landmark,
    title: "Payouts",
  },
  {
    detail: "Payments that need a look, and late ones to decide",
    href: "/manage/issues",
    permission: "report.view_financial",
    icon: TriangleAlert,
    title: "Payment issues",
  },
  {
    detail: "Add a branch, change one, or close it",
    href: "/manage/branches",
    permission: "branch.manage",
    icon: Store,
    title: "Branches",
  },
  {
    detail: "Hand the business to someone else",
    href: "/manage/transfer",
    permission: "ownership.transfer",
    icon: KeyRound,
    title: "Transfer ownership",
  },
];

export default function Home() {
  const net = useNetInfo();
  const online = net.isConnected !== false;
  const release = useRelease();
  const shop = useShop();
  const state = useSync();
  const person = usePerson();
  const memberships = useMemberships();
  const active = useLocal(activeStaff);
  const { businessId } = placeFor(memberships ?? []);
  const me = memberships?.find((m) => m.businessId === businessId);
  // What is shown follows whoever is active on the phone, not who signed in.
  const role = active?.role ?? me?.role;
  const sells = role !== undefined && can(role, "sale.create");
  // The server acts for whoever is signed in. A colleague who took the phone
  // over by their own PIN sells, and is offered nothing that would act as
  // the signed-in person: no managing, no PIN change, no signing out.
  const self = useActsAsSelf();
  const manageable =
    self && me ? MANAGE.filter((item) => can(me.role, item.permission)) : [];
  // Until Omari has verified the business, its owner is shown what is due.
  const verify = self && me ? verifyNotice(me) : null;
  // Nothing to sell yet: whoever may add products is shown how.
  const held = useLocal(listVariants);
  const late = useLocal(unsyncedTooLong);
  const unsent = useLocal(receiptsUnsent);
  const toLookAt = useLocal(attentionSales)?.length ?? 0;
  const starting =
    held?.length === 0 &&
    manageable.some((item) => item.permission === "catalogue.manage");

  return (
    <Screen
      title={shop?.business ?? me?.name ?? "Omari"}
      {...(shop ? { subtitle: shop.branch } : {})}
      onRefresh={sync}
    >
      {!online ? (
        <Banner
          tone="offline"
          text="You're offline. Cash and credit sales still work."
        />
      ) : null}
      {/* UI-SPEC 4.2 item 76: the first sync says what it is doing. */}
      {state.running && !state.ready ? (
        <Banner
          tone="info"
          text="Bringing your products to this phone. It uses a little data, and pictures are not downloaded. If it stops, it carries on from where it was."
        />
      ) : null}
      {verify ? (
        <Banner
          tone="warning"
          text={verify}
          actionLabel="Verify"
          onAction={() => {
            router.push("/apply");
          }}
        />
      ) : null}
      {release.updateRequired ? (
        <Banner
          tone="warning"
          text="Update Omari to keep taking payments."
          actionLabel="Update"
          onAction={() => {
            router.push("/update");
          }}
        />
      ) : null}
      {/* Uninstalling cannot be stopped, so the phone says it plainly (design 7.10). */}
      {late ? (
        <Banner
          tone="warning"
          text="Sales made more than a day ago are still only on this phone. Connect to the internet so they are not lost."
          actionLabel="Sync now"
          onAction={() => {
            void sync();
          }}
        />
      ) : null}
      {unsent &&
      manageable.some((item) => item.href === "/manage/sms-credits") ? (
        <Banner
          tone="warning"
          text="Receipts are not being texted to customers: there are no SMS credits left."
          actionLabel="SMS credits"
          onAction={() => {
            router.push("/manage/sms-credits");
          }}
        />
      ) : null}
      {/* The server answers for whoever signed in, so only they are shown the day. */}
      {self && me && mayOpenReport(me.role, "sales") ? (
        <Enter index={0} style={{ gap: space.lg }}>
          <Today businessId={me.businessId} />
        </Enter>
      ) : null}

      {sells ? (
        <Enter index={1} style={{ gap: space.md }}>
          <Button
            icon={Banknote}
            label="Sell"
            onPress={() => {
              router.push("/sell");
            }}
          />
          <View style={{ flexDirection: "row", gap: space.md }}>
            <Tile
              icon={ReceiptText}
              label="Sales"
              onPress={() => {
                router.push("/sales");
              }}
            />
            <Tile
              icon={QrCode}
              label="Shop QR"
              onPress={() => {
                router.push("/shop-qr");
              }}
            />
            <Tile icon={ShieldCheck} label="Switch staff" onPress={lock} />
          </View>
        </Enter>
      ) : null}

      <Enter index={2} style={{ gap: space.md }}>
        <SectionTitle>On this phone</SectionTitle>
        <Body muted>
          {active
            ? `${active.name}, ${roleWord(active.role)}`
            : "Nobody has entered a PIN on this phone yet."}
        </Body>
        <Group>
          <Row
            icon={RefreshCw}
            title="Sync"
            detail={
              toLookAt > 0
                ? `${syncLine(online, state)}. ${String(toLookAt)} to look at`
                : syncLine(online, state)
            }
            onPress={() => {
              router.push("/sync");
            }}
          />
          {sells ? null : (
            <Row
              icon={ShieldCheck}
              title="Switch staff"
              detail="Hand this phone to a colleague. They enter their PIN."
              onPress={lock}
            />
          )}
          {starting ? (
            <Row
              icon={Plus}
              title="Add what you sell"
              detail="Scan, type, or import your first products"
              onPress={() => {
                router.push("/manage/first-products");
              }}
            />
          ) : null}
        </Group>
      </Enter>

      {manageable.length > 0 ? (
        <Enter index={3} style={{ gap: space.md }}>
          <SectionTitle>Manage</SectionTitle>
          <Group>
            {manageable.map((item) => (
              <Row
                key={item.title}
                icon={item.icon}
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

      <Enter index={4} style={{ gap: space.md }}>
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
        <Enter index={5} style={{ gap: space.md }}>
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
