"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import {
  CardsSkeleton,
  ChartSkeleton,
  FactsSkeleton,
  FiguresSkeleton,
  FormSkeleton,
  ListSkeleton,
  Loading,
  PanelSkeleton,
  PosterSkeleton,
  RecordSkeleton,
  TableSkeleton,
} from "@/components/skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/*
 * The shape of every page, in one place: what stands above its records
 * (`bar`) and the records themselves (`body`). The frame draws both while
 * it finds out who is asking; the page, which draws its own bar at once,
 * takes only its body from here. So a page waits in its own shape from the
 * first moment, and nothing moves when it arrives.
 */

interface Shape {
  bar?: ReactNode;
  body: ReactNode;
}

/** What a page is for, in its two or three lines of small print. */
function Words({ lines = 2 }: { lines?: 1 | 2 | 3 }) {
  return (
    <div className="grid w-full max-w-lg gap-2 py-1">
      {["w-full", "w-11/12", "w-1/3"].slice(0, lines).map((width, at) => (
        <Skeleton
          key={width}
          className={cn("h-3", at === lines - 1 && lines > 1 ? "w-2/3" : width)}
        />
      ))}
    </div>
  );
}
const Press = ({ width = "w-28" }: { width?: string }) => (
  <Skeleton className={cn("h-(--control-height) flex-none", width)} />
);
/** A filter: its small label over its box. */
const Filter = ({ width = "w-44" }: { width?: string }) => (
  <div className={cn("grid gap-1.5 max-sm:w-full", width)}>
    <Skeleton className="h-2.5 w-14" />
    <Skeleton className="h-(--control-height) w-full" />
  </div>
);
/** The choices a list is narrowed by, as pills. */
const Pills = ({ widths }: { widths: readonly string[] }) => (
  <div className="flex flex-wrap gap-2">
    {widths.map((width, at) => (
      <Skeleton key={at} className={cn("h-9 rounded-full", width)} />
    ))}
  </div>
);
const Period = ({ width = "w-64" }: { width?: string }) => (
  <Skeleton className={cn("h-11", width)} />
);
/** What starts a row at its left, and what ends it at its right. */
function Row({ children, end }: { children?: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      {children ?? <span />}
      {end ? <div className="flex flex-wrap items-end gap-3">{end}</div> : null}
    </div>
  );
}
const Buttons = ({ widths }: { widths: readonly string[] }) => (
  <div className="flex flex-wrap gap-2">
    {widths.map((width, at) => (
      <Press key={at} width={width} />
    ))}
  </div>
);

/** The words and the buttons at the left of a shop's QR, the poster at its right. */
const ShopQrSkeleton = () => (
  <div className="mx-auto grid w-full max-w-md items-start gap-5 @[42rem]/main:max-w-4xl @[42rem]/main:grid-cols-[minmax(0,1fr)_21rem] @[42rem]/main:grid-rows-[auto_1fr] @[42rem]/main:gap-x-8">
    <div className="grid gap-4 max-@[42rem]/main:justify-items-center">
      <Skeleton className="h-7 w-28" />
      <Words />
      <Filter width="w-full @[42rem]/main:max-w-64" />
    </div>
    <div className="@[42rem]/main:col-start-2 @[42rem]/main:row-span-2 @[42rem]/main:row-start-1">
      <PosterSkeleton />
    </div>
    <div className="grid gap-4">
      <Buttons widths={["w-20", "w-40"]} />
      <Listed rows={2} />
    </div>
  </div>
);

/** One of a page's cards, with the small print under its heading. */
function Card({
  action = false,
  children,
  words = true,
}: {
  action?: boolean;
  children: ReactNode;
  words?: boolean;
}) {
  return (
    <PanelSkeleton action={action}>
      <div className="grid gap-4">
        {words ? <Skeleton className="-mt-2 h-3 w-2/3 max-w-80" /> : null}
        {children}
      </div>
    </PanelSkeleton>
  );
}

/** A part of a record that is a few lines to read, and what may be pressed under them. */
const Told = ({
  buttons = [],
  lines = 2,
}: {
  buttons?: readonly string[];
  lines?: 1 | 2 | 3;
}) => (
  <PanelSkeleton>
    <div className="grid gap-4">
      <Words lines={lines} />
      {buttons.length > 0 ? <Buttons widths={buttons} /> : null}
    </div>
  </PanelSkeleton>
);
/** A part that is a list: each line with what stands at its end. */
const Lines = ({
  end = "money",
  rows = 3,
}: {
  end?: "badge" | "button" | "money" | "none";
  rows?: number;
}) => (
  <PanelSkeleton>
    <ListSkeleton bare rows={rows} end={end} />
  </PanelSkeleton>
);
const Listed = ({ rows }: { rows: number }) => (
  <PanelSkeleton>
    <FactsSkeleton rows={rows} />
  </PanelSkeleton>
);
/** A small table inside a card. */
const Rows = ({ columns, rows = 6 }: { columns: number; rows?: number }) => (
  <PanelSkeleton>
    <div className="grid">
      {Array.from({ length: rows + 1 }, (_, row) => (
        <div
          key={row}
          className="flex items-center gap-4 border-b border-secondary py-3.5 last:border-b-0"
        >
          <span className="flex-1">
            <Skeleton
              className={cn(
                row === 0 ? "h-3 w-14" : "h-4",
                row > 0 && (row % 2 ? "w-3/5" : "w-2/5"),
              )}
            />
          </span>
          {Array.from({ length: columns - 1 }, (_cell, at) => (
            <span
              key={at}
              className={cn(
                "flex w-24 justify-end",
                at < columns - 2 && "max-sm:hidden",
              )}
            >
              <Skeleton className={row === 0 ? "h-3 w-12" : "h-4 w-18"} />
            </span>
          ))}
        </div>
      ))}
    </div>
  </PanelSkeleton>
);

/** A report's figures, in one card. */
const Counted = ({ count }: { count: number }) => (
  <div className="panel grid grid-cols-2 gap-5 sm:grid-cols-3 @3xl/main:grid-cols-5">
    {Array.from({ length: count }, (_, at) => (
      <div key={at} className="grid gap-2">
        <Skeleton className="h-3 w-24 max-w-full" />
        <Skeleton className="h-5 w-28 max-w-full" />
      </div>
    ))}
  </div>
);
/** One bar in its parts, and what each part is. */
const Parted = ({ parts }: { parts: number }) => (
  <PanelSkeleton>
    <div className="grid max-w-3xl gap-3.5">
      <Skeleton className="h-3 w-full rounded-full" />
      {Array.from({ length: parts }, (_, at) => (
        <div key={at} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <Skeleton className="size-3" />
            <Skeleton className={cn("h-3.5", at % 2 ? "w-28" : "w-40")} />
          </span>
          <Skeleton className="h-3.5 w-28" />
        </div>
      ))}
    </div>
  </PanelSkeleton>
);
/** A bar for each, the longest first. */
const Ranked = ({ rows = 6 }: { rows?: number }) => (
  <PanelSkeleton>
    <div className="grid max-w-3xl gap-5">
      {Array.from({ length: rows }, (_, at) => (
        <div key={at} className="grid gap-2">
          <div className="flex justify-between gap-4">
            <Skeleton className={cn("h-3.5", at % 2 ? "w-32" : "w-44")} />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <Skeleton
            className="h-2 rounded-full"
            style={{ width: `${String(Math.round(96 / (at * 0.45 + 1)))}%` }}
          />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  </PanelSkeleton>
);
const Back = () => <Skeleton className="h-4 w-16" />;
const reportOf = (parts: ReactNode): Shape => ({
  bar: (
    <>
      <Back />
      <Skeleton className="h-7 w-48" />
      <Words lines={1} />
      <div className="flex flex-wrap items-end gap-3">
        <Period />
        <Filter />
      </div>
    </>
  ),
  body: <Loading className="gap-5">{parts}</Loading>,
});
const recordOf = (body: ReactNode): Shape => ({ bar: <Back />, body });

const profile: Shape = {
  body: (
    <Loading>
      <div className="panel flex flex-wrap items-center gap-6">
        <Skeleton className="size-24 rounded-full" />
        <div className="grid gap-2.5">
          <div className="flex gap-2">
            <Skeleton className="h-[30px] w-32" />
            <Skeleton className="h-[30px] w-22" />
          </div>
          <Skeleton className="h-3 w-28" />
        </div>
        <div className="grid gap-2 sm:border-l sm:pl-6">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-3 w-52" />
        </div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <Card action>
            <FactsSkeleton rows={4} />
          </Card>
          <Card action>
            <FactsSkeleton rows={1} />
          </Card>
        </div>
        <div className="grid gap-4">
          <Card>
            <ListSkeleton bare rows={1} lines={2} end="switch" />
          </Card>
          <Card>
            <ListSkeleton bare rows={5} lines={1} end="none" />
          </Card>
        </div>
      </div>
    </Loading>
  ),
};

/** Three or more figures of one month, twice over, as the pilot and revenue pages list them. */
const months = (figures: number): Shape => ({
  bar: <Words />,
  body: (
    <Loading>
      {[0, 1, 2].map((month) => (
        <PanelSkeleton key={month}>
          <div className="grid gap-x-6 gap-y-5 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: figures }, (_, at) => (
              <div key={at} className="grid gap-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
            ))}
          </div>
        </PanelSkeleton>
      ))}
    </Loading>
  ),
});

/** The figures a report opens on, each with its mark and what it compares with. */
const report: Shape = {
  bar: (
    <>
      <Words />
      <Row end={<Filter />}>
        <Period />
      </Row>
    </>
  ),
  body: (
    <Loading>
      <div className="figure-row sm:grid-cols-2 @6xl/main:grid-cols-4">
        {[0, 1, 2, 3].map((at) => (
          <div key={at} className="grid gap-3">
            <div className="flex justify-between">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="size-7" />
            </div>
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-3 w-44 max-w-full" />
          </div>
        ))}
      </div>
      <ChartCardSkeleton />
      <div className="grid gap-4 @3xl/main:grid-cols-2">
        <PanelSkeleton>
          <FactsSkeleton rows={5} />
        </PanelSkeleton>
        <PanelSkeleton>
          <FactsSkeleton rows={5} />
        </PanelSkeleton>
      </div>
    </Loading>
  ),
};

/** A chart's card: its total, its key, and its bars. */
export function ChartCardSkeleton() {
  return (
    <div className="panel grid gap-4">
      <Skeleton className="h-5 w-40" />
      <div className="flex justify-between">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-5 w-32" />
      </div>
      <div className="flex flex-wrap gap-4">
        {[0, 1, 2].map((at) => (
          <span key={at} className="flex items-center gap-2">
            <Skeleton className="size-3" />
            <Skeleton className="h-3 w-32" />
          </span>
        ))}
      </div>
      <ChartSkeleton />
    </div>
  );
}

/** The day in six figures, under its heading. */
export const HomeFigures = () => (
  <div className="figure-row grid-cols-2 @3xl:grid-cols-3 @6xl:grid-cols-6">
    {Array.from({ length: 6 }, (_, at) => (
      <div key={at} className="grid gap-3">
        <Skeleton className="h-3 w-28 max-w-full" />
        <Skeleton className="h-7 w-32 max-w-full" />
      </div>
    ))}
  </div>
);

const home: Shape = {
  body: (
    <Loading className="@container">
      <div className="flex justify-between">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-4 w-44" />
      </div>
      <HomeFigures />
      <div className="panel flex flex-wrap items-center gap-x-6 gap-y-4">
        <Skeleton className="size-32 flex-none" />
        <div className="grid min-w-0 flex-1 basis-64 gap-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-3 w-full max-w-md" />
          <Skeleton className="h-4 w-full max-w-80" />
          <Buttons widths={["w-24", "w-36"]} />
        </div>
      </div>
      <ChartCardSkeleton />
      <div className="grid gap-4 @3xl:grid-cols-2">
        {[5, 4, 2, 5].map((rows, at) => (
          <PanelSkeleton key={at}>
            <FactsSkeleton rows={rows} />
            <Skeleton className="h-4 w-40" />
          </PanelSkeleton>
        ))}
      </div>
    </Loading>
  ),
};

const roles = (columns: readonly string[]): Shape => ({
  bar: <Words />,
  body: (
    <Loading>
      <div className="grid gap-3 @[50rem]/main:hidden">
        {columns.map((column) => (
          <PanelSkeleton key={column} action>
            <ListSkeleton bare rows={4} lines={1} />
          </PanelSkeleton>
        ))}
      </div>
      <div className="hidden overflow-hidden rounded-[14px] bg-card @[50rem]/main:block">
        <div
          className="grid items-start border-b py-4"
          style={{
            gridTemplateColumns: `18rem repeat(${String(columns.length)}, minmax(0, 1fr))`,
          }}
        >
          <span />
          {columns.map((column) => (
            <div key={column} className="grid justify-items-center gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-[30px] w-12" />
            </div>
          ))}
        </div>
        {Array.from({ length: 12 }, (_, row) =>
          row % 6 === 0 ? (
            <div key={row} className="bg-muted px-4 py-3">
              <Skeleton className="h-3 w-24" />
            </div>
          ) : (
            <div
              key={row}
              className="grid items-center border-b border-secondary py-4"
              style={{
                gridTemplateColumns: `18rem repeat(${String(columns.length)}, minmax(0, 1fr))`,
              }}
            >
              <Skeleton className={cn("ml-4 h-4", row % 2 ? "w-44" : "w-56")} />
              {columns.map((column) => (
                <Skeleton
                  key={column}
                  className="size-6 justify-self-center rounded-full"
                />
              ))}
            </div>
          ),
        )}
      </div>
    </Loading>
  ),
});

const auditLines = <ListSkeleton rows={8} lines={3} />;

const productForm: Shape = {
  bar: <Skeleton className="h-7 w-44" />,
  body: (
    <Loading className="gap-5">
      <div className="flex items-center gap-4">
        <Skeleton className="size-20" />
        <div className="grid gap-2">
          <Skeleton className="h-[30px] w-32" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Filter width="w-full" />
        <Filter width="w-full" />
      </div>
      <Skeleton className="h-3 w-24" />
      {[0, 1, 2].map((at) => (
        <span key={at} className="flex gap-3">
          <Skeleton className="size-4 rounded-full" />
          <span className="grid gap-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-56" />
          </span>
        </span>
      ))}
      <Rows columns={4} rows={2} />
    </Loading>
  ),
};
const importing: Shape = {
  bar: <Back />,
  body: (
    <Loading>
      <Skeleton className="h-14 w-full" />
      <PanelSkeleton>
        <div className="grid gap-4">
          <Words />
          <div className="grid justify-items-center gap-4 rounded-control border border-dashed py-10">
            <Skeleton className="size-14 rounded-full" />
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-56" />
            <Press width="w-32" />
          </div>
        </div>
      </PanelSkeleton>
    </Loading>
  ),
};

const BUSINESS: Record<string, Shape> = {
  audit: {
    bar: (
      <>
        <Words lines={3} />
        <Pills widths={["w-22", "w-22", "w-18"]} />
        <Pills widths={["w-24", "w-20", "w-24", "w-16", "w-18", "w-20"]} />
      </>
    ),
    body: auditLines,
  },
  branches: {
    bar: (
      <>
        <Press />
        <Words lines={1} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Branch", "Where", "Digital address", "Status", "Actions"]}
        end="badge"
        rows={3}
        two={["Where"]}
      />
    ),
  },
  branding: {
    body: (
      <Loading>
        <PanelSkeleton>
          <div className="flex items-center gap-5">
            <Skeleton className="size-20 rounded-full" />
            <div className="grid gap-2.5">
              <div className="flex gap-2">
                <Skeleton className="h-[30px] w-28" />
                <Skeleton className="h-[30px] w-22" />
              </div>
              <Skeleton className="h-3 w-44" />
            </div>
          </div>
        </PanelSkeleton>
        <PanelSkeleton action>
          <FactsSkeleton rows={3} />
        </PanelSkeleton>
        <Card action>
          <FactsSkeleton rows={2} />
        </Card>
      </Loading>
    ),
  },
  customers: {
    bar: (
      <>
        <Row
          end={
            <>
              <Filter width="w-60" />
              <Press width="w-22" />
            </>
          }
        >
          <Buttons widths={["w-22", "w-22", "w-36"]} />
        </Row>
        <Words lines={1} />
        <Pills widths={["w-24", "w-24", "w-40"]} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Name", "Phone number", "Owes"]}
        right={["Owes"]}
      />
    ),
  },
  "customers/:id": recordOf(
    <RecordSkeleton facts={4}>
      <Told lines={1} buttons={["w-36", "w-36"]} />
      <Lines rows={3} />
      <Told buttons={["w-44", "w-36"]} />
      <Told lines={1} />
    </RecordSkeleton>,
  ),
  "customers/credit-book": {
    bar: (
      <>
        <Words />
        <Pills widths={["w-32", "w-32"]} />
        <Skeleton className="h-8 w-72" />
        <Press width="w-52" />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Customer", "Owes", "How long", "Limit and due date"]}
        right={["Owes"]}
        two={["Customer"]}
      />
    ),
  },
  "customers/import": importing,
  expenses: {
    bar: (
      <>
        <Period />
        <Row
          end={
            <>
              <Filter />
              <Filter />
            </>
          }
        >
          <Buttons widths={["w-40", "w-28"]} />
        </Row>
        <Words lines={1} />
        <Pills widths={["w-26", "w-22"]} />
      </>
    ),
    body: (
      <Loading>
        <Skeleton className="h-9 w-72" />
        <TableSkeleton
          columns={["Day", "Category", "Note", "Branch", "Amount"]}
          right={["Amount"]}
        />
      </Loading>
    ),
  },
  help: {
    body: (
      <Loading>
        <PanelSkeleton>
          <div className="grid gap-5">
            <Filter width="w-60" />
            <div className="grid gap-1.5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-24 w-full" />
            </div>
            <Press width="w-20" />
            <ListSkeleton bare rows={2} lines={3} />
          </div>
        </PanelSkeleton>
      </Loading>
    ),
  },
  home,
  issues: {
    bar: (
      <>
        <Skeleton className="h-13 w-84 max-w-full rounded-full" />
        <Row end={<Filter />}>
          <Words />
        </Row>
      </>
    ),
    body: (
      <Loading className="panel gap-0 py-1">
        {[0, 1, 2, 3, 4].map((at) => (
          <div key={at} className="grid gap-2 border-b py-4 last:border-b-0">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3.5 w-80 max-w-full" />
            <Skeleton className="h-3 w-44" />
            <Skeleton className="h-5 w-28 rounded-full" />
          </div>
        ))}
      </Loading>
    ),
  },
  "issues/:id": recordOf(
    <RecordSkeleton buttons={1} facts={1}>
      <Told />
      <Told lines={3} buttons={["w-52", "w-40"]} />
    </RecordSkeleton>,
  ),
  messages: {
    bar: (
      <>
        <Skeleton className="h-5 w-52" />
        <Words />
        <Press width="w-36" />
      </>
    ),
    body: (
      <Loading className="panel gap-0 py-1">
        {[0, 1, 2, 3].map((at) => (
          <div key={at} className="grid gap-2.5 border-b py-4 last:border-b-0">
            <Skeleton className="h-4 w-full max-w-lg" />
            <span className="flex items-center gap-3">
              <Skeleton className="h-5 w-18 rounded-full" />
              <Skeleton className="h-3 w-56" />
            </span>
          </div>
        ))}
      </Loading>
    ),
  },
  "messages/:id": recordOf(
    <RecordSkeleton buttons={0} facts={5}>
      <Told lines={1} />
      <Listed rows={6} />
    </RecordSkeleton>,
  ),
  "messages/new": { body: <FormSkeleton fields={4} className="panel" /> },
  notifications: {
    bar: (
      <Row end={<Press width="w-36" />}>
        <Skeleton className="h-5 w-28" />
      </Row>
    ),
    body: <ListSkeleton rows={9} thumb="square" />,
  },
  "payment-account": {
    body: (
      <Loading>
        <PanelSkeleton>
          <Words />
        </PanelSkeleton>
      </Loading>
    ),
  },
  payouts: {
    bar: <Words lines={3} />,
    body: (
      <Loading>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="panel grid gap-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-3 w-full" />
          </div>
        </div>
        <TableSkeleton
          columns={[
            "Paid out",
            "Payments",
            "Customers paid",
            "Fees",
            "To your wallet",
          ]}
          right={["Payments", "Customers paid", "Fees", "To your wallet"]}
        />
      </Loading>
    ),
  },
  "payouts/:id": recordOf(
    <RecordSkeleton buttons={0} facts={4}>
      <Lines rows={8} />
    </RecordSkeleton>,
  ),
  "phone-app": {
    body: (
      <Loading>
        {[0, 1].map((at) => (
          <div key={at} className="panel">
            <ListSkeleton bare rows={1} lines={3} end="switch" />
          </div>
        ))}
      </Loading>
    ),
  },
  plan: {
    bar: (
      <>
        <Words />
        <Skeleton className="h-12 w-full" />
      </>
    ),
    body: (
      <Loading>
        <PanelSkeleton>
          <div className="grid grid-cols-2 gap-5">
            {[0, 1, 2, 3, 4].map((at) => (
              <div key={at} className="grid gap-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-36 max-w-full" />
              </div>
            ))}
          </div>
        </PanelSkeleton>
        <PanelSkeleton>
          <ListSkeleton bare rows={3} end="money" />
        </PanelSkeleton>
      </Loading>
    ),
  },
  products: {
    bar: (
      <>
        <Row
          end={
            <>
              <Filter width="w-60" />
              <Filter />
              <Press width="w-22" />
            </>
          }
        >
          <Buttons widths={["w-22", "w-36"]} />
        </Row>
        <Words lines={1} />
        <Pills widths={["w-20", "w-24"]} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Product", "Category", "Variants", "Price"]}
        thumb="square"
        tick
      />
    ),
  },
  "products/:id": recordOf(
    <RecordSkeleton picture="square" facts={2}>
      <Lines rows={2} end="button" />
      <Told lines={1} />
    </RecordSkeleton>,
  ),
  "products/:id/edit": productForm,
  "products/categories": {
    bar: (
      <Row end={<Press width="w-36" />}>
        <Words lines={1} />
      </Row>
    ),
    body: (
      <Loading className="panel gap-0 py-1">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((at) => (
          <div
            key={at}
            className="flex items-center justify-between gap-4 border-b py-4 last:border-b-0"
          >
            <div className="grid flex-1 gap-2">
              <Skeleton className={cn("h-4", at % 2 ? "w-32" : "w-24")} />
              <Skeleton className="h-3 w-20" />
            </div>
            <div className="flex gap-5 max-sm:hidden">
              {["w-14", "w-18", "w-14", "w-14"].map((width, button) => (
                <Skeleton key={button} className={cn("h-4", width)} />
              ))}
            </div>
          </div>
        ))}
      </Loading>
    ),
  },
  "products/import": importing,
  "products/starter": {
    bar: (
      <>
        <Back />
        <Skeleton className="h-7 w-60" />
        <Words />
      </>
    ),
    body: (
      <Loading>
        <div className="grid items-start gap-4 @[56rem]/main:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="panel hidden gap-6 @[56rem]/main:grid">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((at) => (
              <Skeleton
                key={at}
                className={cn("h-4", at % 2 ? "w-40" : "w-28")}
              />
            ))}
          </div>
          <div className="grid gap-4">
            <Filter width="w-full" />
            <PanelSkeleton action>
              <div>
                {[0, 1, 2, 3, 4, 5, 6].map((at) => (
                  <div
                    key={at}
                    className="flex items-center gap-3 border-b border-secondary py-3.5 last:border-b-0"
                  >
                    <Skeleton className="size-4 flex-none rounded-full" />
                    <div className="grid flex-1 gap-2">
                      <Skeleton
                        className={cn("h-4", at % 2 ? "w-44" : "w-56")}
                      />
                      <Skeleton className="h-3 w-28" />
                    </div>
                  </div>
                ))}
              </div>
            </PanelSkeleton>
          </div>
        </div>
      </Loading>
    ),
  },
  "products/new": productForm,
  profile,
  recipes: {
    bar: <Words lines={3} />,
    body: <ListSkeleton rows={4} />,
  },
  "recipes/:id": {
    bar: (
      <>
        <Back />
        <Skeleton className="h-7 w-60" />
      </>
    ),
    body: (
      <Loading>
        <Skeleton className="h-5 w-20 rounded-full" />
        <Words />
        <Skeleton className="h-5 w-40" />
        <div className="max-w-prose">
          <ListSkeleton rows={3} lines={1} end="money" />
        </div>
        <Press width="w-40" />
      </Loading>
    ),
  },
  reports: report,
  "reports/credit": reportOf(
    <>
      <Counted count={6} />
      <Ranked rows={5} />
    </>,
  ),
  "reports/customers": reportOf(
    <>
      <Counted count={4} />
      <Parted parts={3} />
      <Rows columns={3} />
    </>,
  ),
  "reports/daily": reportOf(
    <>
      <Counted count={7} />
      <Parted parts={3} />
      <Rows columns={2} rows={4} />
    </>,
  ),
  "reports/exceptions": reportOf(
    <>
      <Counted count={1} />
      <Rows columns={3} />
    </>,
  ),
  "reports/payments": reportOf(
    <>
      <Counted count={9} />
      <Parted parts={3} />
    </>,
  ),
  "reports/products": reportOf(
    <>
      <Ranked rows={8} />
      <Rows columns={3} />
    </>,
  ),
  "reports/profit": reportOf(
    <>
      <Counted count={3} />
      <Parted parts={4} />
      <Rows columns={2} rows={5} />
    </>,
  ),
  "reports/sales": reportOf(
    <>
      <Counted count={5} />
      <ChartCardSkeleton />
      <Rows columns={5} />
    </>,
  ),
  "reports/staff": reportOf(
    <>
      <Ranked rows={5} />
      <Rows columns={4} />
    </>,
  ),
  "reports/statement": {
    bar: (
      <>
        <Back />
        <Words lines={2} />
        <div className="flex flex-wrap items-end gap-3">
          <Period />
          <Press width="w-40" />
        </div>
      </>
    ),
    body: (
      <TableSkeleton columns={["Days", "Branches", "Number", "Made", "By"]} />
    ),
  },
  "reports/statement/:id": recordOf(
    <RecordSkeleton buttons={3} facts={5}>
      <Counted count={2} />
      <Lines rows={6} />
    </RecordSkeleton>,
  ),
  "reports/stock": reportOf(
    <>
      <Counted count={6} />
      <Rows columns={3} />
    </>,
  ),
  "reports/tax": reportOf(
    <>
      <Counted count={4} />
      <Told lines={3} />
    </>,
  ),
  roles: roles(["Owner", "Manager", "Cashier", "Stock keeper"]),
  sales: {
    bar: (
      <>
        <Period width="w-52" />
        <Row
          end={
            <>
              <Filter />
              <Filter />
            </>
          }
        >
          <Words />
        </Row>
        <div className="flex flex-wrap gap-6 py-1">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <div className="grid grid-cols-2 gap-5 border-t pt-4 sm:grid-cols-5">
          {[0, 1, 2, 3, 4].map((at) => (
            <div key={at} className="grid gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4.5 w-24" />
            </div>
          ))}
        </div>
      </>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Sale",
          "When",
          "Sold by",
          "Customer",
          "Paid by",
          "Total",
          "State",
        ]}
        right={["Total"]}
        two={["Sold by"]}
      />
    ),
  },
  "sales/new": {
    bar: (
      <span className="flex gap-2">
        <Skeleton className="h-9 w-18 rounded-full" />
        <Skeleton className="h-9 w-32 rounded-full" />
      </span>
    ),
    body: (
      <Loading>
        <div className="grid items-start gap-4 @[64rem]/main:grid-cols-[minmax(0,1fr)_25rem]">
          <div className="panel">
            <ListSkeleton bare rows={7} thumb="square" end="money" />
          </div>
          <div className="panel">
            <Lines rows={5} />
          </div>
        </div>
      </Loading>
    ),
  },
  "sales/:id": recordOf(
    <RecordSkeleton facts={5}>
      <Lines rows={3} />
      <Lines rows={1} end="badge" />
    </RecordSkeleton>,
  ),
  "sales/attention": {
    bar: (
      <>
        <Skeleton className="h-13 w-84 max-w-full rounded-full" />
        <Row end={<Press width="w-36" />}>
          <Words />
        </Row>
        <Pills widths={["w-14", "w-18", "w-24"]} />
      </>
    ),
    body: (
      <TableSkeleton
        from="60rem"
        columns={[
          "Item",
          "Why, and what to do",
          "Sent by",
          "Made",
          "Amount",
          "Status",
          "Actions",
        ]}
        right={["Amount"]}
        rows={5}
        two={["Sent by"]}
        end="button"
      />
    ),
  },
  "shop-qr": {
    body: <ShopQrSkeleton />,
  },
  sms: {
    body: (
      <Loading>
        <Card action>
          <FactsSkeleton rows={1} />
        </Card>
        <Card action>
          <Skeleton className="h-5 w-20 rounded-full" />
        </Card>
      </Loading>
    ),
  },
  staff: {
    bar: (
      <>
        <Press width="w-36" />
        <Words lines={1} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Name", "Phone", "Role", "Branches", "Actions"]}
        end="badge"
        rows={6}
        thumb="round"
      />
    ),
  },
  stock: {
    bar: (
      <>
        <Row
          end={
            <>
              <Filter />
              <Filter width="w-60" />
              <Press width="w-22" />
            </>
          }
        >
          <Press width="w-34" />
        </Row>
        <Words lines={1} />
        <Pills widths={["w-26", "w-26"]} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Item",
          "On hand",
          "Low at",
          "Average cost",
          "Value",
          "Actions",
        ]}
        end="button"
      />
    ),
  },
  "stock/batches/:id": { body: <ListSkeleton rows={5} /> },
  "stock/expiry": {
    bar: (
      <Row
        end={
          <>
            <Filter />
            <Filter />
          </>
        }
      >
        <Words lines={3} />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={["Item", "Batch", "Last day", "On hand", "Value", "Actions"]}
        right={["On hand", "Value"]}
        end="badge"
      />
    ),
  },
  "stock/movements": {
    bar: (
      <>
        <Row
          end={
            <>
              <Filter />
              <Filter />
            </>
          }
        >
          <Skeleton className="h-6 w-44" />
        </Row>
        <Words lines={1} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["When", "Item", "Change", "What happened", "Branch", "From"]}
      />
    ),
  },
  "stock/receipts": {
    bar: (
      <Row end={<Filter />}>
        <Press width="w-34" />
      </Row>
    ),
    body: <ListSkeleton rows={8} />,
  },
  "stock/receipts/:id": recordOf(
    <RecordSkeleton buttons={0} facts={2}>
      <Rows columns={5} rows={4} />
    </RecordSkeleton>,
  ),
  "stock/receipts/new": {
    body: (
      <Loading>
        <div className="grid gap-4">
          <FormSkeleton fields={4} className="panel" />
          <div className="grid items-start gap-4 @[64rem]/main:grid-cols-[minmax(0,1fr)_26rem]">
            <div className="panel">
              <ListSkeleton bare rows={6} thumb="square" />
            </div>
            <div className="panel">
              <Lines rows={4} />
            </div>
          </div>
        </div>
      </Loading>
    ),
  },
  invoices: {
    bar: (
      <Row end={<Press width="w-30" />}>
        <span className="flex gap-2">
          <Skeleton className="h-9 w-22 rounded-full" />
          <Skeleton className="h-9 w-20 rounded-full" />
        </span>
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Number",
          "Customer",
          "Sent",
          "Due",
          "Total",
          "Left to pay",
          "Status",
        ]}
        right={["Total", "Left to pay"]}
        end="badge"
      />
    ),
  },
  "invoices/new": { body: <FormSkeleton fields={6} className="panel" /> },
  "invoices/:id/edit": { body: <FormSkeleton fields={6} className="panel" /> },
  "invoices/:id": recordOf(
    <RecordSkeleton buttons={3} facts={6}>
      <Lines rows={4} />
    </RecordSkeleton>,
  ),
  suppliers: {
    bar: (
      <Row end={<Press width="w-36" />}>
        <Skeleton className="h-11 w-72 max-w-full" />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Supplier",
          "Phone",
          "Where",
          "Deliveries",
          "Last one",
          "Spent",
        ]}
        right={["Deliveries", "Spent"]}
      />
    ),
  },
  "suppliers/:id": recordOf(
    <RecordSkeleton buttons={3} facts={5}>
      <Lines rows={5} />
    </RecordSkeleton>,
  ),
  "stock/stocktakes": {
    bar: (
      <Row
        end={
          <>
            <Filter />
            <Filter />
          </>
        }
      >
        <Words lines={3} />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Stocktake",
          "Branch",
          "Covers",
          "Counts",
          "Started",
          "Status",
        ]}
        right={["Counts"]}
        end="badge"
        rows={6}
      />
    ),
  },
  "stock/stocktakes/:id": recordOf(
    <RecordSkeleton buttons={0} facts={6}>
      <Rows columns={3} rows={9} />
    </RecordSkeleton>,
  ),
  "stock/transfers": {
    bar: (
      <Row
        end={
          <>
            <Filter />
            <Filter />
          </>
        }
      >
        <Words lines={3} />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={["Transfer", "From and to", "Items", "Sent", "Status"]}
        right={["Items"]}
        end="badge"
        rows={6}
      />
    ),
  },
  "stock/transfers/:id": recordOf(
    <RecordSkeleton buttons={0} facts={5}>
      <Lines rows={4} end="none" />
    </RecordSkeleton>,
  ),
  tax: {
    bar: <Words />,
    body: (
      <Loading>
        <PanelSkeleton action>
          <FactsSkeleton rows={3} />
        </PanelSkeleton>
        <Card>
          <ListSkeleton bare rows={2} lines={2} end="button" />
          <Skeleton className="h-[30px] w-32" />
        </Card>
      </Loading>
    ),
  },
  texts: {
    body: (
      <Loading>
        <div className="panel grid gap-6 sm:grid-cols-2">
          <div className="grid content-start gap-3">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-8 w-24" />
          </div>
          <div className="grid gap-3">
            <Skeleton className="h-4 w-52" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
        <Skeleton className="h-5 w-32" />
        <CardsSkeleton className="sm:grid-cols-3" count={2} lines={3} />
        <Press width="w-32" />
        <PanelSkeleton>
          <ListSkeleton bare rows={5} end="money" />
        </PanelSkeleton>
      </Loading>
    ),
  },
  wallet: {
    bar: <Words />,
    body: (
      <Loading>
        <div className="grid gap-3">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-3 w-64" />
          <Press width="w-40" />
        </div>
      </Loading>
    ),
  },
};

const settingRows = (rows: number): Shape => ({
  bar: <Words />,
  body: (
    <Loading>
      <PanelSkeleton>
        <ListSkeleton bare rows={rows} lines={2} end="button" />
      </PanelSkeleton>
    </Loading>
  ),
});
export const ProviderCardsSkeleton = () => (
  <div className="grid gap-4 @[44rem]/main:grid-cols-3">
    {[0, 1, 2].map((at) => (
      <div key={at} className="panel grid gap-3">
        <div className="flex justify-between">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-5 w-24 rounded-full" />
        </div>
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-3 w-full" />
      </div>
    ))}
  </div>
);

const PILOT_COLUMNS = [
  "Week of",
  "Payments on time",
  "Not recorded",
  "Paid twice",
  "Stock matched",
  "Selling 5 days",
  "Texts delivered",
];

const CONSOLE: Record<string, Shape> = {
  audit: {
    bar: (
      <div className="flex flex-wrap items-end gap-3">
        <Filter width="w-48" />
        <Filter width="w-48" />
        <Filter width="w-48" />
        <Press width="w-18" />
      </div>
    ),
    body: auditLines,
  },
  businesses: {
    bar: (
      <>
        <div className="flex flex-wrap items-end gap-3">
          <Filter width="w-60" />
          <Press width="w-22" />
        </div>
        <Pills
          widths={[
            "w-14",
            "w-48",
            "w-28",
            "w-24",
            "w-44",
            "w-28",
            "w-22",
            "w-26",
            "w-20",
          ]}
        />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Business", "Merchant code", "Type", "Status", "Since"]}
        end="badge"
      />
    ),
  },
  "businesses/:id": recordOf(
    <RecordSkeleton buttons={0} facts={7}>
      <div className="grid items-start gap-4 @[80rem]/main:grid-cols-2">
        <PanelSkeleton action>
          <div className="grid gap-3">
            <Skeleton className="h-7 w-52" />
            <Skeleton className="h-3 w-40" />
          </div>
        </PanelSkeleton>
        <PanelSkeleton action>
          <div className="grid gap-3">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-2 w-full rounded-full" />
            <Skeleton className="h-3 w-24" />
          </div>
        </PanelSkeleton>
      </div>
      <Told buttons={["w-36"]} />
      <Lines rows={4} />
    </RecordSkeleton>,
  ),
  exceptions: {
    bar: (
      <>
        <Words />
        <Row
          end={
            <>
              <Filter />
              <Filter />
              <Filter />
            </>
          }
        />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Kind", "Business", "Amount", "Waiting", "Whose to act"]}
        right={["Amount"]}
      />
    ),
  },
  "exceptions/:id/:id": recordOf(
    <RecordSkeleton buttons={0} facts={2}>
      <PanelSkeleton>
        <div className="grid gap-4">
          <Words />
          <div className="grid gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-6 w-28" />
          </div>
        </div>
      </PanelSkeleton>
      <Told lines={1} buttons={["w-44", "w-40"]} />
      <Lines rows={3} />
      <Listed rows={3} />
    </RecordSkeleton>,
  ),
  legal: {
    bar: <Words />,
    body: (
      <Loading>
        {[0, 1].map((at) => (
          <div
            key={at}
            className="panel flex flex-wrap items-start justify-between gap-4"
          >
            <div className="grid gap-2.5">
              <span className="flex items-center gap-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-5 w-40 rounded-full" />
              </span>
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
            <span className="flex gap-2">
              <Skeleton className="h-[30px] w-26" />
              <Skeleton className="h-[30px] w-14" />
              <Skeleton className="h-[30px] w-16" />
            </span>
          </div>
        ))}
      </Loading>
    ),
  },
  notifications: {
    bar: <Skeleton className="h-5 w-36" />,
    body: <ListSkeleton rows={8} thumb="square" />,
  },
  operators: {
    bar: (
      <Row end={<Press width="w-36" />}>
        <Words lines={1} />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={["Name", "Role", "Status", "Signs in with", "Actions"]}
        rows={6}
        end="badge"
        thumb="round"
        two={["Name"]}
      />
    ),
  },
  "payment-accounts": {
    bar: (
      <>
        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1].map((at) => (
              <div
                key={at}
                className="flex items-start gap-3 rounded-control border p-4"
              >
                <Skeleton className="size-4 flex-none rounded-full" />
                <div className="grid flex-1 gap-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <div className="flex flex-wrap items-end gap-3">
          <Filter width="w-60" />
          <Press width="w-22" />
        </div>
        <Pills widths={["w-14", "w-36", "w-44", "w-32"]} />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Business", "Setting", "Their accounts", "Actions"]}
        end="button"
      />
    ),
  },
  pilot: {
    body: (
      <Loading className="gap-6">
        <div className="grid gap-4">
          <Row end={<Filter width="w-52" />}>
            <div className="grid gap-2">
              <Skeleton className="h-7 w-44" />
              <Skeleton className="h-3 w-64" />
            </div>
          </Row>
          <div className="grid gap-4 @[36rem]/main:grid-cols-2 @[60rem]/main:grid-cols-3">
            {[true, false, false, true, true, true].map((bar, at) => (
              <div key={at} className="panel flex flex-col gap-3">
                <div className="flex justify-between gap-3">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-6 w-22 rounded-full" />
                </div>
                <Skeleton className="h-8 w-24" />
                {bar ? <Skeleton className="h-2 w-full rounded-full" /> : null}
                <div className="mt-auto flex justify-between gap-3">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-3 w-16" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <Skeleton className="h-5 w-32" />
        <TableSkeleton columns={PILOT_COLUMNS} right={PILOT_COLUMNS.slice(1)} />
      </Loading>
    ),
  },
  "pilot/phones": {
    bar: (
      <>
        <Back />
        <Skeleton className="h-7 w-48" />
        <Words />
      </>
    ),
    body: (
      <TableSkeleton
        columns={["Business", "Phone", "Branch", "Waiting", "Last seen"]}
      />
    ),
  },
  plans: {
    bar: (
      <Row end={<Press width="w-28" />}>
        <Words lines={3} />
      </Row>
    ),
    body: (
      <>
        <Loading className="panel gap-0 py-1 @[64rem]/main:hidden">
          {[0, 1, 2, 3].map((plan) => (
            <div
              key={plan}
              className="grid gap-4 border-b py-4 last:border-b-0"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="grid gap-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-[30px] w-14" />
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                {[0, 1, 2, 3, 4].map((at) => (
                  <div key={at} className="grid gap-1.5">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-3.5 w-10" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </Loading>
        <div className="hidden @[64rem]/main:block">
          <TableSkeleton
            from="64rem"
            columns={[
              "Plan",
              "A month",
              "Mobile money fee",
              "Branches",
              "Staff",

              "Texts a month",
              "Businesses",
              "Status",
              "Actions",
            ]}
            right={[
              "A month",
              "Mobile money fee",
              "Branches",
              "Staff",

              "Texts a month",
              "Businesses",
            ]}
            rows={4}
            end="button"
          />
        </div>
      </>
    ),
  },
  pricing: {
    body: (
      <Loading>
        <Card action>
          <ListSkeleton bare rows={4} end="button" />
        </Card>
        <Card>
          <div className="flex gap-4">
            <Filter width="w-40" />
            <Filter width="w-40" />
          </div>
          <FactsSkeleton rows={4} />
        </Card>
      </Loading>
    ),
  },
  profile,
  reconciliation: {
    bar: (
      <Row end={<Press width="w-24" />}>
        <Words lines={3} />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={["Started", "How", "Read", "Found", "Outcome"]}
        end="badge"
        two={["Found"]}
      />
    ),
  },
  "reconciliation/:id": recordOf(
    <RecordSkeleton buttons={0} facts={4}>
      <Lines rows={4} end="none" />
    </RecordSkeleton>,
  ),
  reports: {
    ...report,
    bar: (
      <>
        <Words />
        <Period />
      </>
    ),
  },
  revenue: months(5),
  roles: {
    ...roles(["one", "two", "three", "four"]),
    bar: (
      <Row end={<Press width="w-26" />}>
        <Words />
      </Row>
    ),
  },
  "sender-ids": {
    bar: <Words lines={3} />,
    body: (
      <Loading className="panel gap-0 py-1">
        {[0, 1, 2].map((at) => (
          <div
            key={at}
            className="flex items-center justify-between gap-4 border-b py-4 last:border-b-0"
          >
            <div className="grid gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-36" />
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
            <Buttons widths={["w-22", "w-20"]} />
          </div>
        ))}
      </Loading>
    ),
  },
  "settings/:id": settingRows(6),
  "settings/fees": settingRows(2),
  announcements: {
    bar: (
      <Row end={<Press width="w-40" />}>
        <Words />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Announcement",
          "For",
          "Published",
          "Shows until",
          "Read by",
          "Status",
          "Actions",
        ]}
        right={["Read by"]}
        rows={5}
        end="button"
      />
    ),
  },
  "sms-packs": {
    bar: (
      <Row end={<Press width="w-28" />}>
        <Words />
      </Row>
    ),
    body: (
      <TableSkeleton
        columns={[
          "Pack",
          "Texts",
          "Price",
          "Price of a text",
          "Status",
          "Actions",
        ]}
        right={["Texts", "Price", "Price of a text"]}
        rows={4}
        end="button"
      />
    ),
  },
  support: {
    bar: <Pills widths={["w-22", "w-26"]} />,
    body: (
      <Loading>
        {[0, 1, 2].map((at) => (
          <div key={at} className="panel grid gap-3">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-3 w-full max-w-xl" />
            <Skeleton className="h-3 w-2/3 max-w-md" />
            <Skeleton className="h-[30px] w-20" />
          </div>
        ))}
      </Loading>
    ),
  },
  texts: {
    body: (
      <Loading>
        <ProviderCardsSkeleton />
        <Skeleton className="h-5 w-36" />
        <FiguresSkeleton count={5} />
        <Row
          end={
            <>
              <Press width="w-52" />
              <Press width="w-16" />
            </>
          }
        >
          <Skeleton className="h-5 w-28" />
        </Row>
        <TableSkeleton
          columns={[
            "Business",
            "Plan's texts",
            "Bought",
            "Used",
            "Left",
            "Paid",
          ]}
          right={["Plan's texts", "Bought", "Used", "Left", "Paid"]}
          rows={6}
          two={["Business"]}
        />
      </Loading>
    ),
  },
  verification: {
    bar: <Words lines={1} />,
    body: (
      <TableSkeleton
        columns={["Business", "Type", "Registered", "Status", "Waiting"]}
        end="badge"
        rows={5}
      />
    ),
  },
  "verification/:id": recordOf(
    <RecordSkeleton buttons={3} facts={8}>
      <PanelSkeleton action>
        <div className="grid gap-4">
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-3 w-24" />
          <ListSkeleton bare rows={4} lines={1} end="button" />
        </div>
      </PanelSkeleton>
      <PanelSkeleton>
        <ListSkeleton bare rows={3} lines={1} end="badge" />
      </PanelSkeleton>
      <PanelSkeleton>
        <div className="grid gap-3 @[44rem]/main:grid-cols-2">
          {[0, 1, 2, 3].map((at) => (
            <div
              key={at}
              className="flex items-center gap-3 rounded-control border p-3"
            >
              <Skeleton className="size-10 flex-none" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
            </div>
          ))}
        </div>
      </PanelSkeleton>
    </RecordSkeleton>,
  ),
  wallets: {
    bar: <Words lines={3} />,
    body: (
      <TableSkeleton columns={["Business", "New wallet", "Waiting"]} rows={4} />
    ),
  },
  "wallets/:id/:id": recordOf(
    <RecordSkeleton buttons={2} facts={6}>
      <Rows columns={3} rows={3} />
      <Lines rows={2} end="none" />
    </RecordSkeleton>,
  ),
  website: {
    body: (
      <Loading>
        <Card action>
          <FactsSkeleton rows={6} />
        </Card>
      </Loading>
    ),
  },
};

type Side = "business" | "console";
const SHAPES: Record<Side, Record<string, Shape>> = {
  business: BUSINESS,
  console: CONSOLE,
};

const isId = (part: string) => /^[0-9a-f-]{32,36}$/i.test(part);

/** The shape of the page at an address: by its name, an id in it read as any id. */
export function shapeAt(
  side: Side,
  parts: readonly string[],
): Shape | undefined {
  const shapes = SHAPES[side];
  const exact = parts.map((part) => (isId(part) ? ":id" : part)).join("/");
  const last = [...parts.slice(0, -1), ":id"].join("/");
  return shapes[exact] ?? shapes[last];
}

/** The body of a page, while its records come. */
export const PageBody = ({
  of,
  side = "business",
}: {
  of: string;
  side?: Side;
}) => SHAPES[side][of]?.body ?? <ListSkeleton />;

/** The settings, which stand beside a list of themselves. */
const SETTINGS: Record<Side, readonly string[]> = {
  business: ["branding", "sms", "tax", "phone-app", "plan", "audit"],
  console: ["settings", "website", "legal", "audit"],
};

/** The whole page at this address, while the frame finds out who is asking. */
export function PageSkeleton({ side }: { side: Side }) {
  const parts = usePathname().split("/").filter(Boolean);
  // /app/b/<business>/<page>, or /console/<page>.
  const page = parts.slice(side === "business" ? 3 : 1);
  const shape =
    shapeAt(side, page) ??
    SHAPES[side][side === "business" ? "home" : "verification"];
  const drawn = (
    <div className="grid min-w-0 content-start gap-4">
      {shape?.bar}
      {shape?.body}
    </div>
  );
  if (!SETTINGS[side].includes(page[0] ?? "")) return drawn;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
      <div className="panel grid content-start gap-5 max-lg:hidden">
        {["w-24", "w-32", "w-16", "w-24", "w-28", "w-20"].map((width, at) => (
          <Skeleton key={at} className={cn("h-4", width)} />
        ))}
      </div>
      {drawn}
    </div>
  );
}
