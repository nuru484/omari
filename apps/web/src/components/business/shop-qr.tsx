"use client";

import { FactList } from "@/components/business/detail";
import { can, type MembershipView } from "@omari/core";
import { Share2 } from "lucide-react";
import { type ReactNode, useMemo, useState, useSyncExternalStore } from "react";

import { Copyable } from "@/components/copyable";
import { PageBody } from "@/components/page-skeletons";
import { PosterSkeleton } from "@/components/skeletons";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BranchSelect, useBranch } from "@/components/stock/shared";
import { BrandLogo } from "@/components/brand-mark";
import { qrPath } from "@/lib/qr";
import {
  usePayCodeQuery,
  useRotatePayCodeMutation,
} from "@/redux/business-api";

import { type CallError, Confirm, ListState, when } from "./shared";

/** This site's own address, which the QR must carry: known only in the browser. */
const useOrigin = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin,
    () => "",
  );

/** Space around a QR, in modules, that a camera needs to find its edges. */
const QUIET = 4;

const LINK_WORDS = (name: string) => `Pay ${name} by mobile money`;

/** Hands the link to another app, where the browser can: WhatsApp, a message, an email. */
function ShareLink({
  link,
  name,
  size,
}: {
  link: string;
  name: string;
  size?: "sm";
}) {
  const shares = useSyncExternalStore(
    () => () => undefined,
    () => typeof navigator.share === "function",
    () => false,
  );
  if (!shares) return null;
  return (
    <Button
      variant="outline"
      {...(size ? { size } : {})}
      onClick={() => {
        // Closing the share sheet is not a failure.
        navigator
          .share({ text: LINK_WORDS(name), title: name, url: link })
          .catch(() => undefined);
      }}
    >
      <Share2 aria-hidden />
      Share
    </Button>
  );
}

/** The QR of whichever branch is picked: the one the page was opened for, or the first. */
export function ShopQrs({
  first,
  me,
}: {
  /** The branch it was opened for, from the branches or from Home. */
  first: string;
  me: MembershipView;
}) {
  const [picked, setPicked] = useState(first);
  const { branchId, open } = useBranch(me, picked);
  if (!branchId) return <PageBody of="shop-qr" />;
  return (
    <ShopQr key={branchId} branchId={branchId} me={me}>
      {open.length > 1 ? (
        <BranchSelect open={open} value={branchId} onChange={setPicked} />
      ) : null}
    </ShopQr>
  );
}

/** The shop's QR on Home, to scan off the screen or send to a customer. */
export function ShopQrCard({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const [picked, setPicked] = useState("");
  const { branchId, open } = useBranch(me, picked);
  const code = usePayCodeQuery(
    { branchId, businessId },
    { skip: branchId === "" },
  );
  const origin = useOrigin();
  const link = code.data && origin ? `${origin}${code.data.path}` : null;
  const qr = useMemo(() => (link ? qrPath(link) : null), [link]);
  // Home is for reading: what cannot be shown here is left to its own page.
  if (code.error) return null;
  return (
    <section className="panel flex flex-wrap items-center gap-x-6 gap-y-4">
      {qr ? (
        <svg
          role="img"
          aria-label="QR code customers scan to pay you"
          viewBox={`${String(-QUIET)} ${String(-QUIET)} ${String(qr.size + 2 * QUIET)} ${String(qr.size + 2 * QUIET)}`}
          shapeRendering="crispEdges"
          className="size-32 flex-none rounded-control border bg-white"
        >
          <path d={qr.path} fill="#000" />
        </svg>
      ) : (
        <Skeleton className="size-32 flex-none" />
      )}
      <div className="grid min-w-0 flex-1 basis-64 gap-3">
        <div className="grid gap-1">
          <h2 className="type-section-title">Your shop QR</h2>
          <p className="type-help">
            Customers scan it, or open the link, type the amount and pay by
            mobile money.
          </p>
        </div>
        {link ? (
          <Copyable text={link} />
        ) : (
          <Skeleton className="h-4 w-full max-w-80" />
        )}
        <div className="flex flex-wrap items-end gap-2">
          {open.length > 1 ? (
            <div className="w-44">
              <BranchSelect open={open} value={branchId} onChange={setPicked} />
            </div>
          ) : null}
          {link && code.data ? (
            <ShareLink link={link} name={code.data.businessName} />
          ) : null}
          <ButtonLink
            variant="outline"
            href={`/app/b/${businessId}/shop-qr${branchId ? `?branch=${branchId}` : ""}`}
          >
            Open and print
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

/**
 * A branch's own QR for the counter (design 7.13, UI-SPEC 4.1): printed
 * once and stuck where customers pay. They scan it, type the amount and
 * pay; the shop sees the payment and says what it was for. Only the sticker
 * prints: the rest of the page is left out by the print styles.
 */
function ShopQr({
  branchId,
  children,
  me,
}: {
  branchId: string;
  /** The choice of branch, under the words that say what this is. */
  children: ReactNode;
  me: MembershipView;
}) {
  const businessId = me.businessId;
  const code = usePayCodeQuery({ branchId, businessId });
  const [rotate] = useRotatePayCodeMutation();
  const [replacing, setReplacing] = useState(false);
  const origin = useOrigin();
  const link = code.data && origin ? `${origin}${code.data.path}` : null;
  const qr = useMemo(() => (link ? qrPath(link) : null), [link]);

  return (
    // Beside each other where there is room, so the poster is seen whole.
    <section className="mx-auto grid w-full max-w-md items-start gap-5 @[42rem]/main:max-w-4xl @[42rem]/main:grid-cols-[minmax(0,1fr)_21rem] @[42rem]/main:grid-rows-[auto_1fr] @[42rem]/main:gap-x-8 print:block">
      <div className="grid gap-4 max-@[42rem]/main:text-center print:hidden">
        <div className="grid gap-1">
          <h1 className="type-page-title">Shop QR</h1>
          <p className="type-body text-muted-foreground">
            Print this and stick it where customers pay. They scan it, type the
            amount and approve it on their own phone. Each payment shows under
            Sales.
          </p>
        </div>
        <div className="text-left empty:hidden @[42rem]/main:max-w-64">
          {children}
        </div>
      </div>
      <div className="@[42rem]/main:col-start-2 @[42rem]/main:row-span-2 @[42rem]/main:row-start-1">
        <div className="print:hidden">
          <ListState
            error={code.error}
            loading={code.isLoading}
            onRetry={() => void code.refetch()}
            skeleton={<PosterSkeleton />}
          />
        </div>
        {code.data && qr && link ? (
          <div
            data-print-area
            className="bg-card grid w-full justify-items-center gap-2.5 rounded-[14px] border p-5 text-center"
          >
            <p className="text-2xl font-bold">Scan to pay</p>
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {code.data.businessName}
            </p>
            <p className="type-help [overflow-wrap:anywhere]">
              {code.data.branchName}
            </p>
            <svg
              role="img"
              aria-label={`QR code to pay ${code.data.businessName}`}
              viewBox={`${String(-QUIET)} ${String(-QUIET)} ${String(qr.size + 2 * QUIET)} ${String(qr.size + 2 * QUIET)}`}
              shapeRendering="crispEdges"
              className="aspect-square w-full max-w-60 bg-white print:max-w-none"
            >
              <path d={qr.path} fill="#000" />
            </svg>
            <p className="type-body">
              Pay with mobile money. Type the amount, then approve on your
              phone.
            </p>
            {code.data.ussd ? (
              <p className="type-body">
                No smartphone? Dial{" "}
                <span className="font-semibold whitespace-nowrap">
                  {code.data.ussd.dial}
                </span>{" "}
                and enter shop code{" "}
                <span className="font-semibold whitespace-nowrap">
                  {code.data.ussd.shopCode}
                </span>
                .
              </p>
            ) : null}
            <BrandLogo className="h-6 w-auto" />
            <p className="type-help">
              Secured by Omari. Code{" "}
              <span className="type-identifier">{code.data.serial}</span>
            </p>
          </div>
        ) : null}
      </div>
      {code.data && link ? (
        <div className="grid gap-4 print:hidden">
          <div className="flex flex-wrap gap-2 max-@[42rem]/main:justify-center">
            <Button
              onClick={() => {
                window.print();
              }}
            >
              Print
            </Button>
            <ShareLink link={link} name={code.data.businessName} />
            {can(me, "branch.manage") ? (
              <Button
                variant="destructive-outline"
                onClick={() => {
                  setReplacing(true);
                }}
              >
                Replace this code
              </Button>
            ) : null}
          </div>
          <div className="panel">
            <FactList
              rows={[
                ["In use since", when(code.data.since)],
                ["The link it opens", <Copyable key="link" text={link} />],
              ]}
            />
          </div>
          <p className="type-help max-@[42rem]/main:text-center">
            Check the code on your sticker against the one here from time to
            time. If they differ, someone has pasted another sticker over yours:
            take it down and print this one.
          </p>
        </div>
      ) : null}
      {replacing && code.data ? (
        <Confirm
          title={`Replace the QR of ${code.data.branchName}?`}
          confirmLabel="Replace the code"
          destructive
          onClose={() => {
            setReplacing(false);
          }}
          onConfirm={async (): Promise<CallError> =>
            (await rotate({ branchId, businessId })).error
          }
        >
          The sticker you have now stops working at once, wherever it is.
          Customers who scan it are told to ask you for the new one. Print the
          new code and put it up before you take payments by QR again.
        </Confirm>
      ) : null}
    </section>
  );
}
