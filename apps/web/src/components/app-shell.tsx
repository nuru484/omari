"use client";

import { LogOut, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface ShellItem {
  /** The heading it sits under; the pages of every day have none. */
  group?: string;
  href: string;
  icon: LucideIcon;
  label: string;
}

/** On a phone the sidebar is a sheet over the page: choosing a page shuts it. */
function ShutOnNavigate({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar();
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);
  return null;
}

/** A page under another, such as one report, keeps its place marked. */
const isAt = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/**
 * The frame every signed-in page of a side sits in: a sidebar that folds
 * to its icons at the desk and slides in as a sheet on a phone, a bar that
 * names the page being read, and the page itself. It lives in a layout, so
 * it stays put while pages change inside it. Nothing here decides what a
 * person may do; the API does.
 */
export function AppShell({
  children,
  context,
  home,
  items,
  loading = false,
  navLabel,
  notice,
  onSignOut,
  side,
  signingOut,
  who,
}: {
  children: ReactNode;
  /** What the pages are about, under the name: a business and how to leave it. */
  context?: ReactNode;
  home: string;
  items: readonly ShellItem[];
  /** The pages are not known yet: their places are held. */
  loading?: boolean;
  navLabel: string;
  /** Said above every page, such as a suspension. */
  notice?: ReactNode;
  onSignOut: () => void;
  /** Which side of Omari this is, after its name. */
  side?: string;
  signingOut: boolean;
  who: ReactNode;
}) {
  const pathname = usePathname();
  const current = items.find((item) => isAt(pathname, item.href));
  const groups: { items: ShellItem[]; label: string | undefined }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.label === item.group) last.items.push(item);
    else groups.push({ items: [item], label: item.group });
  }

  return (
    <SidebarProvider>
      <ShutOnNavigate pathname={pathname} />
      <Sidebar collapsible="icon" className="print:hidden">
        <SidebarHeader className="gap-3 p-3">
          <Link
            href={home}
            className="flex min-w-0 items-center gap-2.5 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className="font-display grid size-9 flex-none place-items-center rounded-control bg-primary text-lg font-bold text-primary-foreground"
            >
              O
            </span>
            <span className="grid min-w-0 group-data-[collapsible=icon]:hidden">
              <span className="font-display text-lg leading-tight font-bold">
                Omari
              </span>
              {side ? (
                <span className="type-help leading-tight">{side}</span>
              ) : null}
            </span>
          </Link>
          {context ? (
            <div className="grid min-w-0 gap-0.5 rounded-control bg-muted px-3 py-2.5 group-data-[collapsible=icon]:hidden">
              {context}
            </div>
          ) : null}
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label={navLabel} className="grid pb-3">
            {loading ? (
              <SidebarGroup>
                <SidebarMenu>
                  {/* Fixed widths: the server and the browser must draw the same. */}
                  {["w-24", "w-16", "w-28", "w-20", "w-24", "w-14"].map(
                    (width, at) => (
                      <SidebarMenuItem
                        key={at}
                        className="flex h-10 items-center gap-3 px-3"
                      >
                        <Skeleton className="size-4 flex-none" />
                        <Skeleton
                          className={cn(
                            "h-4 group-data-[collapsible=icon]:hidden",
                            width,
                          )}
                        />
                      </SidebarMenuItem>
                    ),
                  )}
                </SidebarMenu>
              </SidebarGroup>
            ) : (
              groups.map((group) => (
                <SidebarGroup key={group.label ?? ""}>
                  {group.label ? (
                    <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                  ) : null}
                  <SidebarMenu>
                    {group.items.map((item) => (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton
                          isActive={item === current}
                          tooltip={item.label}
                          render={
                            <Link
                              href={item.href}
                              aria-current={
                                item === current ? "page" : undefined
                              }
                            />
                          }
                        >
                          <item.icon aria-hidden />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroup>
              ))
            )}
          </nav>
        </SidebarContent>
        <SidebarFooter className="border-t p-3">
          <div className="type-help min-w-0 px-1 [overflow-wrap:anywhere] group-data-[collapsible=icon]:hidden">
            {who}
          </div>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Sign out"
                disabled={signingOut}
                onClick={onSignOut}
              >
                <LogOut aria-hidden />
                <span>Sign out</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-14 flex-none items-center gap-2 border-b bg-card px-3 md:px-5 print:hidden">
          <SidebarTrigger />
          {/* Which business or side this is: on a phone the sidebar is shut. */}
          <p
            title={navLabel}
            className="type-body min-w-0 flex-1 truncate font-semibold"
          >
            {navLabel}
          </p>
          <ThemeToggle />
        </header>
        <main className="@container/main mx-auto grid w-full max-w-7xl min-w-0 flex-1 content-start gap-5 px-4 py-6 md:px-6">
          {notice}
          {/* Keyed by the page, so each one arrives rather than appears. */}
          <div
            key={pathname}
            className="page-enter grid min-w-0 content-start gap-5"
          >
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
