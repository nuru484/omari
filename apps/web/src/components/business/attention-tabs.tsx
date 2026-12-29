import { can, type MembershipView } from "@omari/core";
import Link from "next/link";

const TABS = [
  {
    href: "sales/attention",
    label: "Sales to confirm",
    permission: "sale.approve_override",
  },
  {
    href: "issues",
    label: "Mobile money problems",
    permission: "report.view_financial",
  },
] as const;

/** The two lists of Needs attention, for a member who may open both. */
export function AttentionTabs({
  at,
  me,
}: {
  at: (typeof TABS)[number]["href"];
  me: MembershipView;
}) {
  if (!TABS.every((tab) => can(me, tab.permission))) return null;
  return (
    <nav
      aria-label="Needs attention"
      className="flex w-fit max-w-full gap-1 rounded-pill bg-muted p-1"
    >
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={`/app/b/${me.businessId}/${tab.href}`}
          aria-current={tab.href === at ? "page" : undefined}
          className="flex min-h-11 items-center justify-center rounded-pill px-4 text-center text-sm leading-tight font-medium text-muted-foreground transition-surface outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-card aria-[current]:text-foreground"
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
