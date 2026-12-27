"use client";

import {
  can,
  localPhone,
  type MembershipView,
  newId,
  type SupplierInputWire,
  type SupplierView,
  zSupplierInput,
} from "@omari/core";
import { Truck } from "lucide-react";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { BackTo, Part, RecordPage } from "@/components/business/detail";
import {
  ChangeError,
  Confirm,
  ListState,
  Pager,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { saved } from "@/components/edit-part";
import { PageBody } from "@/components/page-skeletons";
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
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebounced } from "@/hooks/use-debounced";
import { usePageSize } from "@/hooks/use-page-size";
import { dayWord } from "@/lib/day";
import {
  useAddSupplierMutation,
  useArchiveSupplierMutation,
  useEditSupplierMutation,
  useReceiptsQuery,
  useSupplierQuery,
  useSuppliersQuery,
} from "@/redux/stock-api";

import { useBranch } from "./shared";

const FIELDS = [
  ["name", "Name", "Kwame Mensah Wholesale", 120],
  ["phone", "Phone (if you want)", "024 123 4567", 20],
  ["contact", "Who to ask for (if you want)", "Kwame", 80],
  ["location", "Where they are (if you want)", "Makola, Accra", 160],
  ["note", "Note (if you want)", "Delivers on Tuesdays", 300],
] as const;

/** Adds a supplier, or puts one's details right. */
export function SupplierForm({
  businessId,
  name = "",
  onClose,
  onSaved,
  supplier,
}: {
  businessId: string;
  /** What was already typed, for a new one. */
  name?: string;
  onClose: () => void;
  onSaved: (supplier: SupplierView) => void;
  supplier?: SupplierView;
}) {
  const id = useId();
  const [supplierId] = useState(() => supplier?.id ?? newId());
  const [add, adding] = useAddSupplierMutation();
  const [edit, editing] = useEditSupplierMutation();
  const [typed, setTyped] = useState({
    contact: supplier?.contact ?? "",
    location: supplier?.location ?? "",
    name: supplier?.name ?? name,
    note: supplier?.note ?? "",
    phone: supplier?.phone ? localPhone(supplier.phone) : "",
  });
  const [checked, setChecked] = useState(false);
  const body: SupplierInputWire = {
    ...typed,
    id: supplierId,
    phone: typed.phone.trim() || null,
  };
  const read = zSupplierInput.safeParse(body);
  const problem = (field: string) => {
    if (!checked || !read.error?.issues.some((one) => one.path[0] === field))
      return undefined;
    return field === "phone"
      ? "Enter a Ghanaian number, such as 024 123 4567."
      : "Enter the supplier's name.";
  };
  const busy = adding.isLoading || editing.isLoading;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Opened from inside the delivery's own form, which this must not send.
    event.stopPropagation();
    setChecked(true);
    if (!read.success) return;
    const { id: _id, ...rest } = body;
    const sent = supplier
      ? edit({ businessId, edit: rest, supplierId })
      : add({ businessId, supplier: body });
    void sent.then((result) => {
      if (!result.data) return;
      saved(supplier ? "Supplier saved" : "Supplier added");
      onSaved(result.data);
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {supplier ? "Edit the supplier" : "Add a supplier"}
            </DialogTitle>
            <DialogDescription>
              Someone you buy from. Their deliveries are kept together.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={adding.error ?? editing.error} />
          <div className="grid max-h-[55dvh] gap-4 overflow-y-auto p-0.5">
            {FIELDS.map(([field, label, placeholder, max]) => (
              <Field
                key={field}
                {...(problem(field) ? { "data-invalid": true } : {})}
              >
                <FieldLabel htmlFor={`${id}-${field}`}>{label}</FieldLabel>
                <Input
                  id={`${id}-${field}`}
                  {...(field === "phone"
                    ? { inputMode: "tel" as const, type: "tel" }
                    : {})}
                  autoComplete="off"
                  placeholder={placeholder}
                  maxLength={max}
                  value={typed[field]}
                  aria-invalid={problem(field) ? true : undefined}
                  onChange={(event) => {
                    setTyped({ ...typed, [field]: event.target.value });
                  }}
                />
                {problem(field) ? (
                  <FieldError>{problem(field)}</FieldError>
                ) : null}
              </Field>
            ))}
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
              disabled={busy}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const deliveries = (n: number) =>
  `${String(n)} ${n === 1 ? "delivery" : "deliveries"}`;

/** Who the business buys from. */
export function Suppliers({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/suppliers`;
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 250);
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const found = useSuppliersQuery({
    businessId,
    ...(search ? { search } : {}),
    ...(archived ? { archived: "1" as const } : {}),
  });
  const rows = found.data?.suppliers ?? [];
  const costs = can(me, "cost.view");
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Suppliers</h1>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Find a supplier"
          placeholder="Name, person or place"
          className="min-w-0 flex-1 basis-56 sm:max-w-sm"
          maxLength={120}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
        <Button
          variant="outline"
          aria-pressed={archived}
          onClick={() => {
            setArchived(!archived);
          }}
        >
          {archived ? "Show those in use" : "Show archived"}
        </Button>
        {can(me, "stock.receive") ? (
          <Button
            onClick={() => {
              setAdding(true);
            }}
          >
            Add a supplier
          </Button>
        ) : null}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? search
              ? "No supplier matches."
              : archived
                ? "None is archived."
                : "No supplier yet. Add who you buy from, here or while you receive stock."
            : undefined
        }
        skeleton={<PageBody of="suppliers" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-1">
                <Link
                  href={`${base}/${row.id}`}
                  className="type-body line-clamp-2 font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline"
                >
                  {row.name}
                </Link>
                <p className="type-help [overflow-wrap:anywhere]">
                  {[
                    row.phone ? localPhone(row.phone) : null,
                    row.location,
                    deliveries(row.deliveries),
                    row.spent && row.spent !== "0"
                      ? `${money(row.spent)} spent`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Supplier</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Where</TableHead>
                <TableHead className="text-right">Deliveries</TableHead>
                <TableHead>Last one</TableHead>
                {costs ? (
                  <TableHead className="text-right">Spent</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="w-[34%] max-w-0 whitespace-normal">
                    <Link
                      href={`${base}/${row.id}`}
                      title={row.name}
                      className="line-clamp-2 font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline"
                    >
                      {row.name}
                    </Link>
                    {row.contact ? (
                      <span className="type-help line-clamp-1 [overflow-wrap:anywhere]">
                        {row.contact}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.phone ? localPhone(row.phone) : ""}
                  </TableCell>
                  <TableCell className="w-[22%] max-w-0 whitespace-normal">
                    <span
                      className="line-clamp-2 [overflow-wrap:anywhere]"
                      title={row.location ?? undefined}
                    >
                      {row.location}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.deliveries}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.lastOn ? dayWord(row.lastOn) : ""}
                  </TableCell>
                  {costs ? (
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {money(row.spent ?? "0")}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      {adding ? (
        <SupplierForm
          businessId={businessId}
          onClose={() => {
            setAdding(false);
          }}
          onSaved={() => {
            setAdding(false);
          }}
        />
      ) : null}
    </section>
  );
}

/** One supplier: how to reach them, what they brought and what it cost. */
export function SupplierRecord({
  me,
  supplierId,
}: {
  me: MembershipView;
  supplierId: string;
}) {
  const { businessId } = me;
  const base = `/app/b/${businessId}`;
  const found = useSupplierQuery({ businessId, supplierId });
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const { name } = useBranch(me, "");
  const brought = useReceiptsQuery({
    businessId,
    supplierId,
    ...(after ? { after } : {}),
    limit,
  });
  const [archive] = useArchiveSupplierMutation();
  const [open, setOpen] = useState<"archive" | "edit">();
  const supplier = found.data;
  const rows = brought.data?.receipts ?? [];
  const close = () => {
    setOpen(undefined);
  };
  const changes = can(me, "stock.receive");
  return (
    <section className="grid gap-4">
      <BackTo href={`${base}/suppliers`} />
      {supplier ? (
        <RecordPage
          icon={Truck}
          title={supplier.name}
          {...(supplier.archived
            ? { badge: <Badge variant="secondary">Archived</Badge> }
            : {})}
          subtitle={deliveries(supplier.deliveries)}
          actions={
            changes ? (
              <>
                <ButtonLink
                  href={`${base}/stock/receipts/new?supplier=${supplier.id}`}
                >
                  Receive stock
                </ButtonLink>
                <Button
                  variant="outline"
                  onClick={() => {
                    setOpen("edit");
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant={
                    supplier.archived ? "outline" : "destructive-outline"
                  }
                  onClick={() => {
                    setOpen("archive");
                  }}
                >
                  {supplier.archived ? "Use them again" : "Archive"}
                </Button>
              </>
            ) : undefined
          }
          facts={[
            ["Spent with them", supplier.spent ? money(supplier.spent) : null],
            [
              "Phone",
              supplier.phone ? (
                <a
                  key="phone"
                  href={`tel:${supplier.phone}`}
                  className="underline underline-offset-4"
                >
                  {localPhone(supplier.phone)}
                </a>
              ) : null,
            ],
            ["Ask for", supplier.contact],
            ["Where", supplier.location],
            [
              "Last delivery",
              supplier.lastOn ? dayWord(supplier.lastOn) : null,
            ],
            ["Note", supplier.note],
          ]}
        >
          <Part title="Deliveries">
            <ListState
              error={brought.error}
              loading={brought.isLoading}
              onRetry={() => void brought.refetch()}
              empty={
                brought.data && rows.length === 0
                  ? "Nothing received from them yet."
                  : undefined
              }
              skeleton={null}
            />
            <ul className="divide-y">
              {rows.map((row) => (
                <li key={row.id}>
                  <Link
                    href={`${base}/stock/receipts/${row.id}`}
                    className="flex min-h-14 items-center justify-between gap-4 rounded-control py-2.5 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="grid min-w-0 gap-0.5">
                      <span className="type-body font-medium [overflow-wrap:anywhere]">
                        {dayWord(row.receivedOn)}
                        {row.reference ? `, ${row.reference}` : ""}
                      </span>
                      <span className="type-help [overflow-wrap:anywhere]">
                        {row.lines} {row.lines === 1 ? "item" : "items"} at{" "}
                        {name(row.branchId)}
                      </span>
                    </span>
                    {row.total ? (
                      <span className="flex-none font-medium tabular-nums">
                        {money(row.total)}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
            <Pager
              shown={rows.length}
              after={after}
              busy={brought.isFetching}
              next={brought.data?.next}
              words={{ first: "Back to the newest", more: "Older deliveries" }}
              onPage={setAfter}
            />
          </Part>
        </RecordPage>
      ) : (
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="suppliers/:id" />}
        />
      )}
      {open === "edit" && supplier ? (
        <SupplierForm
          businessId={businessId}
          supplier={supplier}
          onClose={close}
          onSaved={close}
        />
      ) : null}
      {open === "archive" && supplier ? (
        <Confirm
          title={
            supplier.archived
              ? `Use ${supplier.name} again?`
              : `Archive ${supplier.name}?`
          }
          confirmLabel={supplier.archived ? "Use again" : "Archive"}
          destructive={!supplier.archived}
          onClose={close}
          onConfirm={async () =>
            (
              await archive({
                archived: !supplier.archived,
                businessId,
                supplierId,
              })
            ).error
          }
        >
          {supplier.archived
            ? "They are offered again when you receive stock."
            : "They are no longer offered when you receive stock. Their deliveries stay on record."}
        </Confirm>
      ) : null}
    </section>
  );
}
