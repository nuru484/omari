"use client";

import type { NotificationView } from "@omari/core";
import { usePageSize } from "@/hooks/use-page-size";
import {
  Banknote,
  Bell,
  Boxes,
  CreditCard,
  LifeBuoy,
  type LucideIcon,
  MessageSquare,
  Receipt,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ListSkeleton } from "@/components/skeletons";
import { ListState, Pager } from "@/components/business/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  useMarkNotificationsReadMutation,
  useNotificationsQuery,
} from "@/redux/notifications-api";

/** Which side's notifications: where the API keeps them, and where they open. */
export interface NoticeSide {
  /** "/businesses/<id>" or "/console". */
  api: string;
  /** Before a business's own links; the console's are whole addresses. */
  pages: string;
  /** The page that lists them all. */
  list: string;
}

const EVERY_MS = 60_000;
const NONE_READ = 0;

/** What a notice is about, by the first word of its kind. */
const ICONS: Record<string, LucideIcon> = {
  business: ShieldCheck,
  campaign: MessageSquare,
  charge: CreditCard,
  device: Smartphone,
  ownership: UserRound,
  payment: TriangleAlert,
  payout: Banknote,
  sale: Receipt,
  sender_id: MessageSquare,
  settlement_account: Wallet,
  staff: UserRound,
  stock: Boxes,
  subscription: CreditCard,
  support: LifeBuoy,
};
const iconOf = (kind: string): LucideIcon =>
  kind === "stock.transfer_sent"
    ? Truck
    : (ICONS[kind.split(".")[0] ?? ""] ?? Bell);

/** "now", "12 min", "3 h", "2 days": how long ago, as short as it can be said. */
export function since(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${String(days)} days`;
}

function Items({
  notifications,
  onOpen,
  side,
}: {
  notifications: readonly NotificationView[];
  onOpen?: () => void;
  side: NoticeSide;
}) {
  const [mark] = useMarkNotificationsReadMutation();
  return (
    <ul>
      {notifications.map((one) => {
        const Icon = iconOf(one.kind);
        const open = () => {
          if (!one.read) void mark({ base: side.api, ids: [one.id] });
          onOpen?.();
        };
        const className = cn(
          "flex w-full items-start gap-3 px-4 py-3 text-left transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          !one.read && "bg-primary-tint/50",
        );
        const body = (
          <>
            <span
              aria-hidden
              className="mt-0.5 grid size-9 flex-none place-items-center rounded-full bg-primary-tint text-primary-strong"
            >
              <Icon className="size-4.5" />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span
                className={cn(
                  "line-clamp-2 text-sm leading-snug [overflow-wrap:anywhere]",
                  one.read ? "font-medium" : "font-semibold",
                )}
              >
                {one.title}
              </span>
              <span className="type-help line-clamp-3 [overflow-wrap:anywhere]">
                {one.body}
              </span>
            </span>
            <span className="flex flex-none items-center gap-2 pt-0.5 text-xs text-muted-foreground">
              {since(one.createdAt)}
              {one.read ? null : (
                <span className="size-2 rounded-full bg-primary">
                  <span className="sr-only">Unread</span>
                </span>
              )}
            </span>
          </>
        );
        return (
          <li key={one.id} className="border-b last:border-b-0">
            {one.link ? (
              <Link
                href={
                  one.link.startsWith("/")
                    ? one.link
                    : `${side.pages}/${one.link}`
                }
                onClick={open}
                className={className}
              >
                {body}
              </Link>
            ) : (
              <button type="button" onClick={open} className={className}>
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The bell in the bar, with how many wait unread, asked for again every
 * minute while the page is looked at. It opens on the latest; one that
 * arrives while the page is open is also said once in the corner.
 */
export function NotificationsBell({ side }: { side: NoticeSide }) {
  const [open, setOpen] = useState(false);
  const found = useNotificationsQuery(
    { base: side.api },
    { pollingInterval: EVERY_MS, skipPollingIfUnfocused: true },
  );
  const [markAll, marking] = useMarkNotificationsReadMutation();
  const rows = found.data?.notifications ?? [];
  const unread = found.data?.unread ?? NONE_READ;

  const newest = useRef<string>(undefined);
  const latest = rows[0];
  const loaded = found.data !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const known = newest.current;
    newest.current = latest?.id ?? "";
    if (known !== undefined && latest && latest.id > known && !latest.read)
      toast(latest.title, { description: latest.body });
  }, [latest, loaded]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={
          unread === 0
            ? "Notifications, none unread"
            : `Notifications, ${String(unread)} unread`
        }
        className="relative grid size-11 flex-none cursor-pointer place-items-center rounded-full transition-surface outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell aria-hidden className="size-5.5" />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute top-1 right-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-destructive px-1 text-[0.6875rem] leading-none font-semibold text-destructive-foreground"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="max-h-(--available-height) w-[min(26rem,calc(100vw-1rem))] gap-0 overflow-hidden p-0"
      >
        <div className="flex min-h-14 flex-none items-center justify-between gap-2 border-b px-4">
          <p className="text-base font-semibold">Notifications</p>
          {unread > 0 ? (
            <Button
              variant="link"
              size="sm"
              disabled={marking.isLoading}
              onClick={() => {
                void markAll({ base: side.api });
              }}
            >
              Mark all as read
            </Button>
          ) : null}
        </div>
        <div className="max-h-[min(60dvh,26rem)] overflow-y-auto overscroll-contain">
          {found.data && rows.length > 0 ? (
            <Items
              side={side}
              notifications={rows.slice(0, 8)}
              onOpen={() => {
                setOpen(false);
              }}
            />
          ) : (
            <ListState
              error={found.error}
              loading={found.isLoading}
              onRetry={() => void found.refetch()}
              empty={found.data ? "Nothing yet." : undefined}
              skeleton={<ListSkeleton bare rows={5} thumb="square" />}
            />
          )}
        </div>
        <div className="flex-none border-t p-2">
          <ButtonLink
            href={side.list}
            variant="ghost"
            className="w-full"
            onClick={() => {
              setOpen(false);
            }}
          >
            See all notifications
          </ButtonLink>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Every notification still kept, old ones among them, a page at a time. */
export function NotificationsList({ side }: { side: NoticeSide }) {
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useNotificationsQuery({
    base: side.api,
    ...(after ? { after } : {}),
    limit,
  });
  const [markAll, marking] = useMarkNotificationsReadMutation();
  const rows = found.data?.notifications ?? [];
  return (
    <section className="grid gap-4">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <h1 className="type-section-title">
          {found.data?.unread
            ? `${found.data.unread.toLocaleString("en-GH")} unread`
            : "You are up to date"}
        </h1>
        {found.data?.unread ? (
          <Button
            variant="outline"
            size="sm"
            disabled={marking.isLoading}
            onClick={() => {
              void markAll({ base: side.api });
            }}
          >
            Mark all as read
          </Button>
        ) : null}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0 ? "No notifications." : undefined
        }
        skeleton={<ListSkeleton rows={9} thumb="square" />}
      />
      {rows.length > 0 ? (
        <div className="overflow-hidden rounded-control border bg-card">
          <Items side={side} notifications={rows} />
        </div>
      ) : null}
      <Pager
        shown={(found.data?.notifications ?? []).length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next ?? null}
        onPage={setAfter}
        words={{ first: "Newest first", more: "Older" }}
      />
    </section>
  );
}
