"use client";

import {
  can,
  type MembershipView,
  Money,
  type ProductView,
  type SellingUnitView,
  unitExample,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useRef, useState } from "react";

import { BackTo, Part } from "@/components/business/detail";
import {
  ConfirmButton,
  ChangeError,
  Confirm,
  ListState,
  when,
} from "@/components/business/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useBranchesQuery } from "@/redux/business-api";
import {
  useArchiveProductMutation,
  useCategoriesQuery,
  usePriceHistoryQuery,
  useProductQuery,
  useRemoveProductImageMutation,
  useSetBranchPriceMutation,
  useSetProductImageMutation,
} from "@/redux/catalogue-api";

import { KIND_WORDS, money, Thumb } from "./shared";
import { SelectField } from "@/components/ui/select-field";
import { ProductTax } from "@/components/tax/tax";

/** A branch's own price for one selling unit: set it, change it, or take it back. */
function BranchPrice({
  businessId,
  onClose,
  unit,
}: {
  businessId: string;
  onClose: () => void;
  unit: SellingUnitView;
}) {
  const id = useId();
  const branches = useBranchesQuery(businessId);
  const [setPrice, state] = useSetBranchPriceMutation();
  const open = (branches.data ?? []).filter(
    (branch) => branch.status === "OPEN",
  );
  const [branchId, setBranchId] = useState("");
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const chosen = branchId || (open[0]?.id ?? "");
  const own = unit.branchPrices.find((held) => held.branchId === chosen);

  const send = (price: null | string) => {
    void setPrice({
      branchId: chosen,
      businessId,
      price,
      unitId: unit.id,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    let price: bigint;
    try {
      price = Money.parse(typed);
    } catch {
      price = -1n;
    }
    if (price < 0n) {
      setProblem("Enter a price, such as 4.50.");
      return;
    }
    setProblem(undefined);
    send(price.toString());
  };

  return (
    <Dialog
      open
      onOpenChange={(now) => {
        if (!now) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>A branch&apos;s own price</DialogTitle>
            <DialogDescription>
              {unit.name} sells for {money(unit.price)} everywhere. Give one
              branch a different price, or take its own price back.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-branch`}>Branch</FieldLabel>
            <SelectField
              id={`${id}-branch`}
              value={chosen}
              onChange={(next) => {
                setBranchId(next);
              }}
            >
              {open.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </SelectField>
            <FieldDescription>
              {own
                ? `Its own price now: ${money(own.price)}.`
                : "It sells at the business's price now."}
            </FieldDescription>
          </Field>
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-price`}>
              Price at this branch (GHS)
            </FieldLabel>
            <Input
              placeholder="12.50"
              id={`${id}-price`}
              value={typed}
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              className="sm:max-w-40"
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            {own ? (
              <Button
                type="button"
                variant="outline"
                disabled={state.isLoading}
                onClick={() => {
                  send(null);
                }}
              >
                Use the business&apos;s price
              </Button>
            ) : null}
            <Button type="submit" disabled={state.isLoading || !chosen}>
              Save price
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The product's picture, and for whoever may change the catalogue, a way to replace it. */
function Picture({
  manages,
  product,
  businessId,
}: {
  businessId: string;
  manages: boolean;
  product: ProductView;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [setImage, setting] = useSetProductImageMutation();
  const [removeImage, removing] = useRemoveProductImageMutation();
  const at = { businessId, productId: product.id };
  return (
    <div className="grid gap-2">
      <Thumb
        imageUrl={product.imageUrl}
        name={product.name}
        className="size-28 text-2xl"
      />
      {manages ? (
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Choose a picture"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void setImage({ ...at, file });
            }}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={setting.isLoading}
            onClick={() => input.current?.click()}
          >
            {setting.isLoading
              ? "Sending"
              : product.imageUrl
                ? "Change picture"
                : "Add a picture"}
          </Button>
          {product.imageUrl ? (
            <ConfirmButton
              variant="ghost"
              size="sm"
              disabled={removing.isLoading}
              title="Remove this picture?"
              ask="The product keeps everything else. To have a picture again you will need to add one."
              confirmLabel="Remove picture"
              onConfirm={async () => (await removeImage(at)).error}
            >
              Remove picture
            </ConfirmButton>
          ) : null}
        </div>
      ) : null}
      <ChangeError error={setting.error ?? removing.error} />
    </div>
  );
}

function PriceHistory({
  businessId,
  productId,
}: {
  businessId: string;
  productId: string;
}) {
  const history = usePriceHistoryQuery({ businessId, productId });
  const branches = useBranchesQuery(businessId);
  const branchName = (id: string) =>
    branches.data?.find((branch) => branch.id === id)?.name ?? "A branch";
  return (
    <section className="panel grid content-start gap-3">
      <h2 className="type-section-title">Price history</h2>
      <ListState
        error={history.error}
        loading={history.isLoading}
        onRetry={() => void history.refetch()}
      />
      <ul className="grid gap-2">
        {(history.data ?? []).map((change) => (
          <li key={change.id} className="grid gap-0.5 border-b pb-2">
            <p className="type-body [overflow-wrap:anywhere]">
              <span className="font-semibold">
                {change.price === null
                  ? "Own price removed"
                  : money(change.price)}
              </span>
              {", "}
              {[change.variant, change.unit].filter(Boolean).join(", ")}
              {change.branchId ? ` at ${branchName(change.branchId)}` : ""}
            </p>
            <p className="type-help [overflow-wrap:anywhere]">
              {when(change.at)}
              {change.by ? `, by ${change.by}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * UI-SPEC 4.2 item 78: a product as it stands, read-only: its variants, the
 * units each is sold in, their prices everywhere and at each branch, and
 * every price it has had. Stock per branch joins it with the stock ledger
 * (build plan 2.3).
 */
export function ProductRecord({
  me,
  productId,
}: {
  me: MembershipView;
  productId: string;
}) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/products`;
  const found = useProductQuery({ businessId, productId });
  const categories = useCategoriesQuery(businessId);
  const branches = useBranchesQuery(businessId);
  const [archive] = useArchiveProductMutation();
  const [pricing, setPricing] = useState<null | SellingUnitView>(null);
  const [confirming, setConfirming] = useState(false);
  const product = found.data;
  const manages = can(me.role, "catalogue.manage");
  const prices = can(me.role, "price.manage");
  const suspended = me.status === "SUSPENDED";

  if (!product)
    return (
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
    );
  const archived = product.status === "ARCHIVED";
  const category = categories.data?.find(
    (held) => held.id === product.categoryId,
  )?.name;
  const branchName = (id: string) =>
    branches.data?.find((branch) => branch.id === id)?.name ?? "A branch";
  const setArchived = (to: boolean) =>
    archive({ archived: to, businessId, productId }).then(
      (result) => result.error,
    );

  return (
    <section className="grid gap-6">
      <BackTo href={base}>Back to products</BackTo>
      {archived ? (
        <Alert variant="warning">
          <AlertDescription>
            This product is archived. It is not sold or counted, and its history
            is kept.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="panel flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-wrap gap-4">
          <Picture
            businessId={businessId}
            manages={manages && !suspended && !archived}
            product={product}
          />
          <div className="grid min-w-0 content-start gap-2">
            <h1 className="type-page-title [overflow-wrap:anywhere]">
              {product.name}
            </h1>
            <div className="flex flex-wrap gap-1">
              <Badge variant="outline">{KIND_WORDS[product.kind]}</Badge>
              {category ? <Badge variant="outline">{category}</Badge> : null}
              {product.tracksBatches ? (
                <Badge variant="outline">Batches and expiry</Badge>
              ) : null}
            </div>
            <p className="type-help">Last changed {when(product.updatedAt)}</p>
            <ProductTax me={me} productId={product.id} />
          </div>
        </div>
        {manages && !suspended ? (
          <div className="flex flex-wrap gap-2">
            {archived ? (
              <Button
                onClick={() => {
                  void setArchived(false);
                }}
              >
                Bring back
              </Button>
            ) : (
              <>
                <ButtonLink href={`${base}/${product.id}/edit`}>
                  Change
                </ButtonLink>
                <Button
                  variant="outline"
                  onClick={() => {
                    setConfirming(true);
                  }}
                >
                  Archive
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>

      <Part title={product.variants.length > 1 ? "Variants" : "How it is sold"}>
        <ul className="grid gap-4">
          {product.variants.map((variant) => (
            <li
              key={variant.id}
              className="grid gap-3 rounded-control border bg-card p-4"
            >
              <p className="type-body [overflow-wrap:anywhere]">
                {variant.name ? (
                  <span className="font-semibold">{variant.name}. </span>
                ) : null}
                {product.kind === "RECIPE" ? (
                  <>
                    Made to order, sold by the {variant.baseUnit}.{" "}
                    <Link
                      href={`/app/b/${businessId}/recipes/${variant.id}`}
                      className="underline underline-offset-4"
                    >
                      Its recipe
                    </Link>
                  </>
                ) : (
                  <>Counted in {variant.baseUnit}.</>
                )}
              </p>
              <ul className="grid gap-3">
                {variant.units.map((unit) => (
                  <li
                    key={unit.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t pt-3"
                  >
                    <div className="grid min-w-0 gap-1">
                      <p className="type-body [overflow-wrap:anywhere]">
                        <span className="font-semibold">{unit.name}</span>
                        {", "}
                        {money(unit.price)}
                      </p>
                      <p className="type-help [overflow-wrap:anywhere]">
                        {unitExample(unit, variant.baseUnit) ??
                          `1 ${variant.baseUnit}`}
                        {unit.barcode ? (
                          <>
                            {". Barcode "}
                            <span className="type-identifier">
                              {unit.barcode}
                            </span>
                          </>
                        ) : (
                          ". No barcode"
                        )}
                      </p>
                      {unit.branchPrices.map((own) => (
                        <p
                          key={own.branchId}
                          className="type-help [overflow-wrap:anywhere]"
                        >
                          {money(own.price)} at {branchName(own.branchId)}
                        </p>
                      ))}
                    </div>
                    {prices && !suspended && !archived ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setPricing(unit);
                        }}
                      >
                        Branch price
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Part>

      {prices ? (
        <PriceHistory businessId={businessId} productId={product.id} />
      ) : null}

      {pricing ? (
        <BranchPrice
          businessId={businessId}
          unit={pricing}
          onClose={() => {
            setPricing(null);
          }}
        />
      ) : null}
      {confirming ? (
        <Confirm
          title={`Archive ${product.name}?`}
          confirmLabel="Archive"
          onConfirm={() => setArchived(true)}
          onClose={() => {
            setConfirming(false);
          }}
        >
          It leaves the lists people sell and count from. Its history and stock
          are kept, and it can be brought back.
        </Confirm>
      ) : null}
    </section>
  );
}
