"use client";

import {
  can,
  type MembershipView,
  stocktakeDifference,
  stocktakeFound,
  type StocktakeLineView,
  type StocktakeRow,
  type StocktakeView,
  stocktakeWord,
  stocktakeWorth,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useId, useState } from "react";

import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { NativeSelect } from "@/components/catalogue/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useBranchesQuery } from "@/redux/business-api";
import {
  useCancelStocktakeMutation,
  usePostStocktakeMutation,
  useStocktakeQuery,
  useStocktakesQuery,
  useSubmitStocktakeMutation,
} from "@/redux/stock-api";

import { amount, BranchSelect, dayWord, itemName } from "./shared";

const standing = (status: StocktakeRow["status"]) =>
  status === "POSTED" ? (
    <Badge variant="success">{stocktakeWord(status)}</Badge>
  ) : status === "CANCELLED" ? (
    <Badge variant="secondary">{stocktakeWord(status)}</Badge>
  ) : (
    <Badge variant="warning">{stocktakeWord(status)}</Badge>
  );

const covers = (row: Pick<StocktakeRow, "whole">) =>
  row.whole ? "The whole branch" : "Some categories";

const counts = (n: number) => `${String(n)} ${n === 1 ? "count" : "counts"}`;

/**
 * UI-SPEC 4.6 item 182: a branch's stock counts, newest first, with where
 * each stands. Counting is done in the app on a phone at the branch; a
 * manager reviews what it found and posts it.
 */
export function Stocktakes({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const id = useId();
  const base = `/app/b/${businessId}/stock`;
  const branches = useBranchesQuery(businessId);
  const open = (branches.data ?? []).filter((one) => one.status === "OPEN");
  const [branchId, setBranchId] = useState("");
  const [status, setStatus] = useState("");
  const [after, setAfter] = useState<string>();
  const found = useStocktakesQuery({
    businessId,
    ...(branchId ? { branchId } : {}),
    ...(status ? { status } : {}),
    ...(after ? { after } : {}),
  });
  const rows = found.data?.stocktakes ?? [];
  const pick = (set: (value: string) => void) => (value: string) => {
    set(value);
    setAfter(undefined);
  };
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <p className="type-help">
          <ButtonLink variant="link" size="sm" href={base}>
            Stock
          </ButtonLink>
        </p>
        <h1 className="type-page-title">Stocktakes</h1>
        <p className="type-help max-w-prose">
          A count of what a branch really holds, set against what the book says.
          Start one and count in the Omari app on a phone at the branch; selling
          can go on meanwhile. A manager reviews what it found and posts the
          differences into stock.
        </p>
      </div>
      <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-2">
        <BranchSelect
          all
          open={open}
          value={branchId}
          onChange={pick(setBranchId)}
        />
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-status`}>Show</FieldLabel>
          <NativeSelect
            id={`${id}-status`}
            value={status}
            onChange={(event) => {
              pick(setStatus)(event.target.value);
            }}
          >
            <option value="">Every stocktake</option>
            <option value="COUNTING">Counting</option>
            <option value="IN_REVIEW">Waiting for review</option>
            <option value="POSTED">Posted</option>
            <option value="CANCELLED">Cancelled</option>
          </NativeSelect>
        </Field>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? after
              ? "No older stocktakes."
              : "No stocktakes here yet."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="grid gap-1 border-b pb-3">
                <Link
                  href={`${base}/stocktakes/${row.id}`}
                  className="type-identifier w-fit font-semibold underline underline-offset-4"
                >
                  {row.number}
                </Link>
                <p className="type-body [overflow-wrap:anywhere]">
                  {row.branch.name}
                </p>
                <p className="type-help">
                  {covers(row)}, {counts(row.counted)}, started{" "}
                  {when(row.startedAt)}
                </p>
                <div>{standing(row.status)}</div>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Stocktake</TableHead>
                <TableHead className="w-2/5">Branch</TableHead>
                <TableHead>Covers</TableHead>
                <TableHead className="text-right">Counts</TableHead>
                <TableHead>Started</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`${base}/stocktakes/${row.id}`}
                      className="type-identifier font-semibold underline underline-offset-4"
                    >
                      {row.number}
                    </Link>
                  </TableCell>
                  <TableCell className="w-2/5 max-w-0">
                    <span
                      title={row.branch.name}
                      className="line-clamp-2 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {row.branch.name}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {covers(row)}
                  </TableCell>
                  <TableCell className="text-right">{row.counted}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {when(row.startedAt)}
                  </TableCell>
                  <TableCell>{standing(row.status)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        onPage={setAfter}
        words={{ first: "Newest stocktakes", more: "Older stocktakes" }}
      />
    </section>
  );
}

const batchWords = (line: StocktakeLineView) =>
  line.batch
    ? `Batch ${line.batch.number}, ${
        line.batch.expiresOn
          ? `last day ${dayWord(line.batch.expiresOn)}`
          : "does not expire"
      }`
    : null;

/** A manager posts the differences, after reading what will happen. */
function Post({
  businessId,
  onClose,
  take,
}: {
  businessId: string;
  onClose: () => void;
  take: StocktakeView;
}) {
  const [post, state] = usePostStocktakeMutation();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <div className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Post stocktake {take.number}?</DialogTitle>
            <DialogDescription>
              {take.summary ? stocktakeFound(take.summary) : ""} Each difference
              is written into {take.branch.name}&apos;s stock. What has sold
              since the count stays sold, and what was not counted is left as it
              is. A posted count cannot be undone: a wrong one is put right with
              an adjustment.
            </DialogDescription>
          </DialogHeader>
          {take.soleCounter ? (
            <Alert variant="warning" folding={false}>
              <AlertTitle>You counted every line yourself</AlertTitle>
              <AlertDescription>
                A count checked by someone other than who counted it catches
                more. You can still post it.
              </AlertDescription>
            </Alert>
          ) : null}
          <ChangeError error={state.error} />
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Not now
            </DialogClose>
            <Button
              disabled={state.isLoading}
              onClick={() => {
                void post({ businessId, stocktakeId: take.id }).then(
                  (result) => {
                    if (!result.error) onClose();
                  },
                );
              }}
            >
              {state.isLoading ? "Posting" : "Post the differences"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Ends a count without posting it, saying why. */
function Cancel({
  businessId,
  onClose,
  take,
}: {
  businessId: string;
  onClose: () => void;
  take: StocktakeView;
}) {
  const id = useId();
  const [cancel, state] = useCancelStocktakeMutation();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length < 3) {
              setProblem("Say why, in a few words.");
              return;
            }
            setProblem(undefined);
            void cancel({
              businessId,
              reason: reason.trim(),
              stocktakeId: take.id,
            }).then((result) => {
              if (!result.error) onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Cancel stocktake {take.number}?</DialogTitle>
            <DialogDescription>
              Nothing it counted is written into stock, and it cannot be opened
              again. A new count can then start at {take.branch.name}.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Why</FieldLabel>
            <Textarea
              placeholder="Counted the wrong shelf"
              id={`${id}-reason`}
              value={reason}
              maxLength={300}
              rows={3}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Keep it
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Cancelling" : "Cancel the count"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The made-to-order items whose recipe uses a miscounted ingredient: where to look when it never matches. */
function UsedIn({
  businessId,
  line,
}: {
  businessId: string;
  line: StocktakeLineView;
}) {
  if (!line.usedIn?.length) return null;
  return (
    <p className="type-help [overflow-wrap:anywhere]">
      Used in{" "}
      {line.usedIn.map((made, at) => (
        <span key={made.variantId}>
          {at > 0 ? ", " : ""}
          <Link
            href={`/app/b/${businessId}/recipes/${made.variantId}`}
            className="underline underline-offset-4"
          >
            {made.name}
          </Link>
        </span>
      ))}
      : check the recipe if this never matches.
    </p>
  );
}

/** The counts, with the book and the difference for someone who may post. */
function Lines({
  businessId,
  take,
}: {
  businessId: string;
  take: StocktakeView;
}) {
  const figures = take.summary !== undefined;
  return (
    <>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {take.lines.map((line) => (
          <li key={line.id} className="grid gap-0.5 border-b pb-3">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {itemName(line)}
            </p>
            {batchWords(line) ? (
              <p className="type-help [overflow-wrap:anywhere]">
                {batchWords(line)}
              </p>
            ) : null}
            <p className="type-body">
              Counted {amount(line.counted, line.baseUnit)}
              {line.figures
                ? `, book ${amount(line.figures.book, line.baseUnit)}`
                : ""}
            </p>
            {line.figures ? (
              <p
                className={
                  line.figures.variance === "0"
                    ? "type-help"
                    : "type-body text-warning font-semibold"
                }
              >
                {stocktakeDifference(line)}
                {stocktakeWorth(line)
                  ? `, ${stocktakeWorth(line)} at cost`
                  : ""}
              </p>
            ) : null}
            <UsedIn businessId={businessId} line={line} />
            <p className="type-help [overflow-wrap:anywhere]">
              {when(line.countedAt)}
              {line.countedBy ? ` by ${line.countedBy}` : ""}
            </p>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead className="w-2/5">Item</TableHead>
            <TableHead className="text-right">Counted</TableHead>
            {figures ? (
              <>
                <TableHead className="text-right">Book</TableHead>
                <TableHead>Difference</TableHead>
                <TableHead className="text-right">At cost</TableHead>
              </>
            ) : (
              <TableHead>Counted at</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {take.lines.map((line) => (
            <TableRow key={line.id}>
              <TableCell className="w-2/5 max-w-0">
                <span
                  title={itemName(line)}
                  className="line-clamp-2 min-w-0 whitespace-normal font-semibold [overflow-wrap:anywhere]"
                >
                  {itemName(line)}
                </span>
                {batchWords(line) ? (
                  <span className="type-help line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                    {batchWords(line)}
                  </span>
                ) : null}
                <UsedIn businessId={businessId} line={line} />
              </TableCell>
              <TableCell className="text-right whitespace-nowrap">
                {amount(line.counted, line.baseUnit)}
              </TableCell>
              {line.figures ? (
                <>
                  <TableCell className="text-right whitespace-nowrap">
                    {amount(line.figures.book, line.baseUnit)}
                  </TableCell>
                  <TableCell
                    className={
                      line.figures.variance === "0"
                        ? "whitespace-nowrap"
                        : "text-warning font-semibold whitespace-nowrap"
                    }
                  >
                    {stocktakeDifference(line)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {stocktakeWorth(line)}
                  </TableCell>
                </>
              ) : (
                <TableCell className="whitespace-nowrap">
                  {when(line.countedAt)}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {take.more ? (
        <p className="type-help">
          The first 500 counts{figures ? ", the largest differences first" : ""}
          . The summary above covers them all.
        </p>
      ) : null}
    </>
  );
}

/**
 * UI-SPEC 4.6 item 182: one stocktake. Whoever counts sees what was
 * counted; someone who may post also sees the book at the moment of each
 * count and the difference, the largest first, and posts or cancels it.
 */
export function StocktakeRecord({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const { stocktakeId } = useParams<{ stocktakeId: string }>();
  const found = useStocktakeQuery({ businessId, stocktakeId });
  const [submit, submitting] = useSubmitStocktakeMutation();
  const [doing, setDoing] = useState<"cancel" | "post" | null>(null);
  const take = found.data;
  const posts = can(me.role, "stocktake.post");
  const mayCancel =
    take?.status === "COUNTING"
      ? can(me.role, "stock.count")
      : take?.status === "IN_REVIEW" && posts;
  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <Link
          href={`/app/b/${businessId}/stock/stocktakes`}
          className="type-help w-fit hover:underline"
        >
          Back to stocktakes
        </Link>
        <h1 className="type-page-title">
          Stocktake{" "}
          {take ? <span className="type-identifier">{take.number}</span> : null}
        </h1>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {take ? (
        <>
          <div className="grid max-w-prose gap-2">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {take.branch.name}
            </p>
            <div>{standing(take.status)}</div>
            <p className="type-body [overflow-wrap:anywhere]">
              {take.whole
                ? "Covers the whole branch"
                : `Covers ${take.categories.map((one) => one.name).join(", ") || "categories since removed"}`}
              . {counts(take.counted)}
              {take.closedAt ? "" : " so far"}; it covers {take.inScope}{" "}
              {take.inScope === 1 ? "item" : "items"}.
            </p>
            <p className="type-help [overflow-wrap:anywhere]">
              Started {when(take.startedAt)}
              {take.startedBy ? ` by ${take.startedBy}` : ""}
            </p>
            {take.status === "POSTED" ? (
              <p className="type-help [overflow-wrap:anywhere]">
                Posted {when(take.closedAt)}
                {take.closedBy ? ` by ${take.closedBy}` : ""}
              </p>
            ) : null}
            {take.status === "CANCELLED" ? (
              <p className="type-body [overflow-wrap:anywhere]">
                Cancelled {when(take.closedAt)}
                {take.closedBy ? ` by ${take.closedBy}` : ""}
                {take.cancelReason ? `: ${take.cancelReason}` : ""}
              </p>
            ) : null}
            {take.note ? (
              <p className="type-body [overflow-wrap:anywhere]">{take.note}</p>
            ) : null}
            {take.status === "COUNTING" ? (
              <p className="type-help">
                Counting is done in the Omari app on a phone at the branch.
                Selling can go on: each count is set against the book as it
                stood when the shelf was looked at.
              </p>
            ) : null}
            {take.status === "IN_REVIEW" && !posts ? (
              <p className="type-help">
                A manager reviews the count and posts it.
              </p>
            ) : null}
          </div>

          {take.summary && take.counted > 0 ? (
            <Alert
              variant={take.summary.differ === 0 ? "success" : "warning"}
              folding={false}
            >
              <AlertTitle>
                {take.status === "POSTED"
                  ? "What it found"
                  : "What it has found so far"}
              </AlertTitle>
              <AlertDescription>
                {stocktakeFound(take.summary)}
              </AlertDescription>
            </Alert>
          ) : null}

          <ChangeError error={submitting.error} />
          {mayCancel || (take.status === "IN_REVIEW" && posts) ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {take.status === "IN_REVIEW" && posts ? (
                <Button
                  onClick={() => {
                    setDoing("post");
                  }}
                >
                  Post the differences
                </Button>
              ) : null}
              {take.status === "COUNTING" &&
              take.counted > 0 &&
              can(me.role, "stock.count") ? (
                <Button
                  disabled={submitting.isLoading}
                  onClick={() => {
                    void submit({ businessId, stocktakeId: take.id });
                  }}
                >
                  {submitting.isLoading
                    ? "Sending"
                    : "Counting is done: send for review"}
                </Button>
              ) : null}
              {mayCancel ? (
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => {
                    setDoing("cancel");
                  }}
                >
                  Cancel the count
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-2">
            <h2 className="type-section-title">
              {take.summary ? "Counts and differences" : "What was counted"}
            </h2>
            {take.lines.length === 0 ? (
              <p className="type-body text-muted-foreground">
                Nothing has been counted yet.
              </p>
            ) : (
              <Lines businessId={businessId} take={take} />
            )}
          </div>

          {doing === "post" ? (
            <Post
              businessId={businessId}
              take={take}
              onClose={() => {
                setDoing(null);
              }}
            />
          ) : null}
          {doing === "cancel" ? (
            <Cancel
              businessId={businessId}
              take={take}
              onClose={() => {
                setDoing(null);
              }}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
