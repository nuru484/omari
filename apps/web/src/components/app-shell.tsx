"use client";

import {
  ChevronDown,
  Globe,
  LogOut,
  type LucideIcon,
  Menu,
  Settings,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type ReactNode,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";

import { BrandLogo, BrandMark } from "@/components/brand-mark";
import { ConfirmSignOut } from "@/components/business/shared";
import { Face } from "@/components/face";
import {
  Announcements,
  type NoticeSide,
  NotificationsBell,
} from "@/components/notifications";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { MENU_COOKIE } from "@/lib/menu-cookie";
import { MenuFolded } from "@/lib/menu-folded";
import { cn } from "@/lib/utils";

export interface ShellItem {
  /** Another address that is this same page, on another of its tabs. */
  also?: string;
  /** How many wait there; nothing is shown for none. */
  count?: number;
  href: string;
  label: string;
}

/** A heading of the menu: its icon and its pages. */
export interface ShellGroup {
  icon: LucideIcon;
  items: readonly ShellItem[];
  label: string;
}

function Waiting({ count }: { count: number | undefined }) {
  return count ? (
    <span className="ml-auto flex-none rounded-full bg-primary-tint px-2 py-0.5 text-xs leading-4 font-medium text-primary-strong tabular-nums">
      {count > 99 ? "99+" : count}
      <span className="sr-only"> waiting</span>
    </span>
  ) : null;
}

/** A page under another, such as one report, keeps its place marked. */
const isAt = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** The page being read: the longest address in the menu that it sits under. */
export function currentPage(
  groups: readonly ShellGroup[],
  pathname: string,
): { group: ShellGroup; item: ShellItem } | undefined {
  let best: { group: ShellGroup; item: ShellItem } | undefined;
  for (const group of groups)
    for (const item of group.items)
      if (
        (isAt(pathname, item.href) ||
          (item.also !== undefined && isAt(pathname, item.also))) &&
        item.href.length > (best?.item.href.length ?? 0)
      )
        best = { group, item };
  return best;
}

const listeners = new Set<() => void>();
const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => {
    listeners.delete(heard);
  };
};
/** The menu stands open until this device folds it: a cookie, so the first paint knows. */
const isOpen = () => !document.cookie.includes(`${MENU_COOKIE}=folded`);
function keep(open: boolean) {
  document.cookie = `${MENU_COOKIE}=${open ? "open" : "folded"}; path=/; max-age=31536000; samesite=lax`;
  for (const heard of listeners) heard();
}

const ROW =
  "flex min-h-11 w-full items-center gap-3.5 rounded-control px-3 text-left text-sm transition-surface outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The headings one under another, each opening to its pages. */
function MenuList({
  current,
  groups,
  heading,
  loading,
  onChoose,
  onHeading,
}: {
  current: ReturnType<typeof currentPage>;
  groups: readonly ShellGroup[];
  heading: string | undefined;
  loading: boolean;
  onChoose?: () => void;
  onHeading: (label: string) => void;
}) {
  if (loading)
    return (
      <ul className="grid gap-0.5 p-3">
        {/* Fixed widths: the server and the browser must draw the same. */}
        {[
          "w-14",
          "w-16",
          "w-32",
          "w-12",
          "w-12",
          "w-20",
          "w-14",
          "w-34",
          "w-16",
        ].map((width, at) => (
          <li key={at} className="flex h-11.5 items-center gap-3.5 px-3">
            <Skeleton className="size-5 flex-none rounded-[6px]" />
            <Skeleton className={cn("h-4", width)} />
          </li>
        ))}
      </ul>
    );
  return (
    <ul className="grid gap-0.5 p-3">
      {groups.map((group) => {
        const [only] = group.items;
        const here = group === current?.group;
        const open = heading === group.label;
        const body = (
          <>
            <group.icon
              aria-hidden
              className="size-5 flex-none text-primary-strong"
              strokeWidth={1.9}
            />
            <span className="min-w-0 flex-1">{group.label}</span>
          </>
        );
        return (
          <li key={group.label}>
            {group.items.length === 1 && only ? (
              <Link
                href={only.href}
                aria-current={here ? "page" : undefined}
                {...(onChoose ? { onClick: onChoose } : {})}
                className={cn(
                  ROW,
                  "aria-[current]:bg-primary-tint aria-[current]:font-medium",
                )}
              >
                {body}
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  aria-expanded={open}
                  className={ROW}
                  onClick={() => {
                    onHeading(open ? "" : group.label);
                  }}
                >
                  {body}
                  {open ? null : (
                    <Waiting
                      count={group.items.reduce(
                        (sum, { count = 0 }) => sum + count,
                        0,
                      )}
                    />
                  )}
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      "size-5 flex-none text-muted-foreground transition-motion",
                      open && "rotate-180",
                    )}
                  />
                </button>
                {open ? (
                  <ul className="pb-1.5">
                    {group.items.map((item) => (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={
                            item === current?.item ? "page" : undefined
                          }
                          {...(onChoose ? { onClick: onChoose } : {})}
                          className="flex min-h-10 items-center rounded-control pr-3 pl-11.5 text-sm text-muted-foreground transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current]:bg-primary-tint aria-[current]:font-medium aria-[current]:text-foreground"
                        >
                          {item.label}
                          <Waiting count={item.count} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const intoView = (link: HTMLAnchorElement | null) => {
  link?.scrollIntoView({ block: "nearest", inline: "center" });
};

/**
 * The settings, side by side with what each holds: their names down the
 * left at the desk, and along the top on a phone.
 */
function SettingsTabs({
  children,
  items,
  pathname,
}: {
  children: ReactNode;
  items: readonly ShellItem[];
  pathname: string;
}) {
  return (
    <div className="grid min-w-0 items-start gap-4 @[52rem]/main:grid-cols-[13.5rem_minmax(0,1fr)]">
      <nav
        aria-label="Settings"
        className="panel no-scrollbar min-w-0 overflow-x-auto !p-1.5 @[52rem]/main:sticky @[52rem]/main:top-21 print:hidden"
      >
        <ul className="flex gap-1 @[52rem]/main:grid">
          {items.map((item) => (
            <li key={item.href} className="flex-none">
              <Link
                href={item.href}
                // On a phone the row scrolls: the one open is brought into it.
                ref={isAt(pathname, item.href) ? intoView : undefined}
                aria-current={isAt(pathname, item.href) ? "page" : undefined}
                className="flex min-h-10 items-center rounded-control px-3 text-sm whitespace-nowrap text-muted-foreground transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current]:bg-primary-tint aria-[current]:font-medium aria-[current]:text-foreground"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {/* Its own container: what is inside is laid out by the room it has. */}
      <div className="@container/main min-w-0">
        <div
          key={pathname}
          className="page-enter grid min-w-0 content-start gap-4"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** The foot of every signed-in page: whose it is, and Omari's own words. */
function AppFooter({ owner }: { owner?: string }) {
  return (
    <footer className="border-t bg-card print:hidden">
      <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-3 px-4 py-4 lg:flex-row lg:justify-between lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo className="h-6 w-auto flex-none" />
          <span
            title={owner}
            className="line-clamp-1 max-w-80 border-l pl-3 text-xs text-muted-foreground [overflow-wrap:anywhere]"
          >
            {owner ?? "Sales, stock and mobile money"}
          </span>
        </div>
        <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground lg:flex-row lg:gap-4">
          <p>© {new Date().getFullYear()} Omari. All rights reserved.</p>
          <nav aria-label="Footer" className="flex gap-x-4">
            {[
              { href: "/terms", label: "Terms" },
              { href: "/privacy", label: "Privacy" },
              { href: "/contact", label: "Contact" },
            ].map(({ href, label }) => (
              // Another root layout, so a whole page load either way.
              <a
                key={href}
                href={href}
                className="flex min-h-11 items-center underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring lg:min-h-0"
              >
                {label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}

const BAR_BUTTON =
  "grid size-11 flex-none place-items-center rounded-full transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The frame every signed-in page of a side sits in, after a tablet till's
 * back office: a white bar with the menu button and the name of the page,
 * and the menu down the left. At the desk the menu folds to a rail of its
 * icons and the device remembers it; on a phone it is a drawer
 * over the page. It lives in a layout, so it stays put while pages change
 * inside it. Nothing here decides what a person may do; the API does.
 */
export function AppShell({
  account,
  children,
  context,
  face,
  groups,
  home,
  loading = false,
  navLabel,
  notice,
  notices,
  onSignOut,
  owner,
  settings = [],
  side,
  signingOut,
  title,
  who,
}: {
  /** More of a person's own pages, in the menu under their picture. */
  account?: readonly ShellItem[];
  children: ReactNode;
  /** What the pages are about, over the menu: a business and how to leave it. */
  context?: ReactNode;
  /** The person signed in, for the button that opens their menu. */
  face?: { name: string; photoUrl: null | string | undefined };
  groups: readonly ShellGroup[];
  home: string;
  /** The pages are not known yet: their places are held. */
  loading?: boolean;
  navLabel: string;
  /** Said above every page, such as a suspension. */
  notice?: ReactNode;
  /** Whose notifications the bell shows; none until that is known. */
  notices?: NoticeSide;
  onSignOut: () => Promise<unknown>;
  /** Whose pages these are, named at the foot; Omari's own when absent. */
  owner?: string;
  /** The settings this person may open: in their menu, and as tabs. */
  settings?: readonly ShellItem[];
  /** Which side of Omari this is, after its name. */
  side?: string;
  signingOut: boolean;
  /** What this page is called, while the pages are not known yet. */
  title?: string | undefined;
  who: ReactNode;
}) {
  const pathname = usePathname();
  const folded = useContext(MenuFolded);
  const docked = useSyncExternalStore(subscribe, isOpen, () => !folded);
  const [drawer, setDrawer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The heading opened by hand; until then, the one the page is under. "" is all shut.
  const [chosen, setChosen] = useState<string>();
  const current = currentPage(groups, pathname);
  const [firstSetting] = settings;
  const inSettings = settings.some((item) => isAt(pathname, item.href));
  const heading = chosen ?? current?.group.label;
  const list = (onChoose?: () => void) => (
    <nav aria-label={navLabel}>
      <MenuList
        current={current}
        groups={groups}
        heading={heading}
        loading={loading}
        onHeading={setChosen}
        {...(onChoose ? { onChoose } : {})}
      />
    </nav>
  );
  const about = context ? (
    <div className="grid min-w-0 gap-0.5 border-b px-5 py-3.5">{context}</div>
  ) : null;

  return (
    <div className="app-frame min-h-dvh bg-background">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-card focus:px-4 focus:py-2"
      >
        Skip to the page
      </a>
      <header className="fixed inset-x-0 top-0 z-30 flex h-17 items-center gap-1.5 border-b bg-bar pr-2 pl-1.5 text-foreground md:pl-3.5 print:hidden">
        <button
          type="button"
          aria-label="Open the menu"
          className={cn(BAR_BUTTON, "md:hidden")}
          onClick={() => {
            setDrawer(true);
          }}
        >
          <Menu aria-hidden className="size-6" />
        </button>
        <button
          type="button"
          aria-expanded={docked}
          aria-label={docked ? "Fold the menu" : "Open the menu"}
          className={cn(BAR_BUTTON, "max-md:hidden")}
          onClick={() => {
            keep(!docked);
          }}
        >
          <Menu aria-hidden className="size-6" />
        </button>
        <Link
          href={home}
          aria-label="Omari, home"
          className="ml-1.5 flex-none rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:hidden"
        >
          <BrandLogo className="h-8 w-auto" />
        </Link>
        <span
          aria-hidden
          className="mx-3 h-6 w-px flex-none bg-foreground/20 max-md:hidden"
        />
        <p className="min-w-0 flex-1 truncate px-1.5 text-lg font-semibold tracking-tight">
          {pathname === notices?.list
            ? "Notifications"
            : inSettings
              ? "Settings"
              : (current?.item.label ??
                account?.find((item) => isAt(pathname, item.href))?.label ??
                title ??
                navLabel)}
          {side ? (
            <span className="ml-3 align-middle text-xs font-normal text-foreground/75 max-sm:hidden">
              {side}
            </span>
          ) : null}
        </p>
        <div className="[&_button]:size-11 [&_button]:rounded-full [&_button]:text-foreground [&_button:hover]:bg-foreground/10">
          <ThemeToggle />
        </div>
        {notices ? <NotificationsBell side={notices} /> : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Your account"
            className={cn(BAR_BUTTON, "cursor-pointer")}
          >
            {face?.photoUrl ? (
              <Face {...face} className="size-9" />
            ) : (
              <span className="grid size-9 place-items-center rounded-full bg-muted text-foreground">
                <UserRound aria-hidden className="size-4.5" />
              </span>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <div className="type-help px-3 py-2 [overflow-wrap:anywhere]">
              {who}
            </div>
            <DropdownMenuSeparator />
            {(account ?? []).map((item) => (
              <DropdownMenuItem
                key={item.href}
                render={<Link href={item.href} />}
              >
                <UserRound aria-hidden />
                {item.label}
              </DropdownMenuItem>
            ))}
            {firstSetting ? (
              <DropdownMenuItem render={<Link href={firstSetting.href} />}>
                <Settings aria-hidden />
                Settings
              </DropdownMenuItem>
            ) : null}
            {/* A tab of its own, so the work here stays open. */}
            <DropdownMenuItem
              render={<a href="/" target="_blank" rel="noopener" />}
            >
              <Globe aria-hidden />
              Omari website
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={signingOut}
              onClick={() => {
                setLeaving(true);
              }}
            >
              <LogOut aria-hidden />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {/* The desk's menu: whole, or a rail of the headings' icons. */}
      <aside
        className={cn(
          "no-scrollbar fixed bottom-0 left-0 z-20 overflow-y-auto border-r bg-card pt-17 text-foreground transition-[width] duration-200 max-md:hidden print:hidden",
          docked ? "w-64 lg:w-68" : "w-18",
          "top-0",
        )}
      >
        {docked ? (
          <>
            {about}
            {list()}
          </>
        ) : (
          <nav aria-label={navLabel}>
            <ul className="py-2">
              {groups.map((group) => {
                const [first] = group.items;
                const here = group === current?.group;
                const className = cn(
                  "relative grid h-14 w-full place-items-center transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  here && "bg-primary-tint",
                );
                const body = (
                  <>
                    {here ? (
                      <span
                        aria-hidden
                        className="absolute inset-y-0 left-0 w-1 bg-primary"
                      />
                    ) : null}
                    <group.icon
                      aria-hidden
                      className="size-5 text-primary-strong"
                      strokeWidth={1.9}
                    />
                    <span className="sr-only">{group.label}</span>
                  </>
                );
                return (
                  <li key={group.label}>
                    {group.items.length === 1 && first ? (
                      <Link
                        href={first.href}
                        title={group.label}
                        aria-current={here ? "page" : undefined}
                        className={className}
                      >
                        {body}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        title={group.label}
                        className={className}
                        onClick={() => {
                          setChosen(group.label);
                          keep(true);
                        }}
                      >
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </aside>

      {leaving ? (
        <ConfirmSignOut
          onClose={() => {
            setLeaving(false);
          }}
          onSignOut={onSignOut}
        />
      ) : null}

      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          className={cn(
            "w-[min(20rem,88vw)] gap-0 overflow-y-auto bg-card p-0 text-foreground md:hidden",
          )}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Menu</SheetTitle>
            <SheetDescription>The pages you can open.</SheetDescription>
          </SheetHeader>
          <div className="flex items-center gap-3 bg-bar px-5 py-4">
            <BrandMark className="h-9 w-auto flex-none" />
            <div className="min-w-0 pr-8 text-sm leading-snug [overflow-wrap:anywhere]">
              {who}
            </div>
          </div>
          {about}
          {list(() => {
            setDrawer(false);
          })}
        </SheetContent>
      </Sheet>

      <div
        className={cn(
          "flex min-h-dvh min-w-0 flex-col pt-17 transition-[padding] duration-200 print:p-0",
          docked ? "md:pl-64 lg:pl-68" : "md:pl-18",
        )}
      >
        {notices ? <Announcements side={notices} /> : null}
        <main
          id="content"
          tabIndex={-1}
          className="@container/main mx-auto grid w-full max-w-7xl min-w-0 flex-1 content-start gap-4 p-3 pb-12 outline-none sm:p-5 lg:p-6"
        >
          {notice}
          {/* Keyed by the page, so each one arrives rather than appears. */}
          {inSettings ? (
            <div className="app-page min-w-0">
              <SettingsTabs items={settings} pathname={pathname}>
                {children}
              </SettingsTabs>
            </div>
          ) : (
            <div
              key={pathname}
              className="app-page page-enter grid min-w-0 content-start gap-4"
            >
              {children}
            </div>
          )}
        </main>
        <AppFooter {...(owner ? { owner } : {})} />
      </div>
    </div>
  );
}
