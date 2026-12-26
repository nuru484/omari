"use client";

import {
  isStarterFor,
  type MembershipView,
  STARTER_PRODUCTS,
  starterCategories,
  type StarterChosen,
  starterFresh,
  starterPrice,
  type StarterProduct,
  starterReady,
} from "@omari/core";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { BackTo } from "@/components/business/detail";
import { ChangeError, ListState } from "@/components/business/shared";
import { PageBody } from "@/components/page-skeletons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  useAddStarterProductsMutation,
  useStarterQuery,
} from "@/redux/catalogue-api";

function PriceBox({
  label,
  name,
  onChange,
  value,
  wrong,
}: {
  label: string;
  /** The product, for someone who hears the box and not the line it is on. */
  name: string;
  onChange: (text: string) => void;
  value: string;
  wrong: boolean;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 flex-1 basis-32 gap-1 sm:max-w-44">
      <Label htmlFor={id} className="type-help">
        {label}
        <span className="sr-only">, {name}</span>
      </Label>
      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-sm text-muted-foreground"
        >
          GHS
        </span>
        <Input
          id={id}
          value={value}
          inputMode="decimal"
          maxLength={12}
          autoComplete="off"
          placeholder="0.00"
          className="pl-13"
          aria-invalid={wrong ? true : undefined}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      </div>
    </div>
  );
}

function Item({
  chosen,
  onChange,
  onTick,
  product,
  taken,
}: {
  chosen: StarterChosen | undefined;
  onChange: (next: StarterChosen) => void;
  onTick: (on: boolean) => void;
  product: StarterProduct;
  taken: boolean;
}) {
  const id = useId();
  const { baseUnit, kind, name, pack } = product;
  const wrong = (text: string) => text.trim() !== "" && !starterPrice(text);
  return (
    <li className="grid gap-3 border-b border-secondary py-3.5 last:border-b-0">
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={taken || chosen !== undefined}
          disabled={taken}
          onCheckedChange={onTick}
        />
        <Label htmlFor={id} className="grid min-w-0 flex-1 gap-0.5 font-normal">
          <span className="type-body font-medium [overflow-wrap:anywhere]">
            {name}
          </span>
          <span className="type-help">
            {taken
              ? "Already in your products"
              : `Sold by the ${baseUnit}${pack ? `, or a ${pack.name} of ${String(pack.holds)}` : ""}`}
          </span>
        </Label>
      </div>
      {chosen && !taken ? (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 pl-7">
          <PriceBox
            label={`Price a ${baseUnit}`}
            name={name}
            value={chosen.price}
            wrong={wrong(chosen.price)}
            onChange={(price) => {
              onChange({ ...chosen, price });
            }}
          />
          {pack ? (
            <PriceBox
              label={`Price a ${pack.name} (optional)`}
              name={name}
              value={chosen.packPrice}
              wrong={wrong(chosen.packPrice)}
              onChange={(packPrice) => {
                onChange({ ...chosen, packPrice });
              }}
            />
          ) : null}
          {kind === "STOCKED" ? (
            <div className="flex min-h-(--control-height) items-center gap-2.5">
              <Switch
                id={`${id}-dates`}
                checked={chosen.tracksBatches}
                onCheckedChange={(tracksBatches) => {
                  onChange({ ...chosen, tracksBatches });
                }}
              />
              <Label htmlFor={`${id}-dates`} className="font-normal">
                Keep expiry dates
                <span className="sr-only">, {name}</span>
              </Label>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Omari's own list of what shops sell (design 7.4): tick what you sell,
 * give your price, and they are your products. The categories of the
 * shop's own trade come first; nothing is added without a price.
 */
export function StarterProducts({ me }: { me: MembershipView }) {
  const id = useId();
  const router = useRouter();
  const { businessId } = me;
  const base = `/app/b/${businessId}/products`;
  const found = useStarterQuery(businessId);
  const [add, state] = useAddStarterProductsMutation();
  const [picked, setPicked] = useState<null | string>(null);
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<ReadonlyMap<string, StarterChosen>>(
    new Map(),
  );
  const taken = useMemo(() => new Set(found.data?.taken), [found.data]);

  if (!found.data)
    return (
      <section className="grid gap-4">
        <BackTo href={base} />
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="products/starter" />}
        />
      </section>
    );

  const trade = found.data.category;
  const categories = starterCategories(trade);
  const category = picked ?? categories[0] ?? "";
  const typed = search.trim().toLowerCase();
  const shown = STARTER_PRODUCTS.filter((product) =>
    typed
      ? product.name.toLowerCase().includes(typed)
      : product.category === category,
  );
  const ready = starterReady(chosen);
  const unpriced = chosen.size - ready.length;
  const inCategory = (name: string) =>
    STARTER_PRODUCTS.filter(
      (product) => product.category === name && chosen.has(product.name),
    ).length;

  const change = (edit: (next: Map<string, StarterChosen>) => void) => {
    const next = new Map(chosen);
    edit(next);
    setChosen(next);
  };
  const free = shown.filter(({ name }) => !taken.has(name));
  const all = free.length > 0 && free.every(({ name }) => chosen.has(name));

  return (
    <section className="grid gap-4">
      <BackTo href={base} />
      <div className="grid gap-1">
        <h1 className="type-page-title">Choose from our list</h1>
        <p className="type-help max-w-prose">
          Tick what you sell and give your price. You can change anything later,
          and add barcodes when you have the goods at hand.
        </p>
      </div>
      <div className="grid items-start gap-4 @[56rem]/main:grid-cols-[17rem_minmax(0,1fr)]">
        <nav
          aria-label="Categories"
          className="panel hidden max-h-[calc(100dvh-7rem)] overflow-y-auto !p-1.5 @[56rem]/main:sticky @[56rem]/main:top-21 @[56rem]/main:block"
        >
          <ul className="grid gap-0.5">
            {categories.map((name, at) => {
              const n = inCategory(name);
              const first =
                !isStarterFor(name, trade) &&
                isStarterFor(categories[at - 1] ?? "", trade);
              return (
                <li key={name}>
                  {first ? (
                    <p className="type-help px-3 pt-4 pb-1">Other trades</p>
                  ) : null}
                  <button
                    type="button"
                    aria-current={
                      !typed && name === category ? "true" : undefined
                    }
                    onClick={() => {
                      setPicked(name);
                      setSearch("");
                    }}
                    className="flex min-h-10 w-full items-center justify-between gap-2 rounded-control px-3 text-left text-sm text-muted-foreground transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current]:bg-primary-tint aria-[current]:font-medium aria-[current]:text-foreground"
                  >
                    {name}
                    {n > 0 ? (
                      <span className="flex-none rounded-full bg-primary px-2 text-xs leading-5 font-medium text-primary-foreground tabular-nums">
                        {n}
                        <span className="sr-only"> chosen</span>
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="grid min-w-0 gap-4">
          <div className="grid gap-3 sm:grid-cols-2 @[56rem]/main:grid-cols-1">
            <div className="grid gap-1.5 @[56rem]/main:hidden">
              <Label htmlFor={`${id}-category`}>Category</Label>
              <SelectField
                id={`${id}-category`}
                value={category}
                onChange={(next) => {
                  setPicked(next);
                  setSearch("");
                }}
              >
                {categories.map((name) => (
                  <option key={name} value={name}>
                    {name}
                    {inCategory(name) > 0
                      ? ` (${String(inCategory(name))} chosen)`
                      : ""}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-search`}>Find a product</Label>
              <Input
                id={`${id}-search`}
                type="search"
                placeholder="Milo"
                autoComplete="off"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
              />
            </div>
          </div>
          <div className="panel grid gap-2">
            <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
              <h2 className="type-section-title">
                {typed
                  ? `${String(shown.length)} ${shown.length === 1 ? "match" : "matches"}`
                  : category}
              </h2>
              {free.length > 1 ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    change((next) => {
                      for (const product of free)
                        if (all) next.delete(product.name);
                        else if (!next.has(product.name))
                          next.set(product.name, starterFresh(product));
                    });
                  }}
                >
                  {all ? "Clear all" : "Tick all"}
                </Button>
              ) : null}
            </div>
            {shown.length === 0 ? (
              <p className="type-help py-6 text-center">
                Nothing on the list has that name. You can add it yourself from
                Products.
              </p>
            ) : (
              <ul className="grid">
                {shown.map((product) => (
                  <Item
                    key={product.name}
                    product={product}
                    chosen={chosen.get(product.name)}
                    taken={taken.has(product.name)}
                    onTick={(on) => {
                      change((next) => {
                        if (on) next.set(product.name, starterFresh(product));
                        else next.delete(product.name);
                      });
                    }}
                    onChange={(next_) => {
                      change((next) => next.set(product.name, next_));
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
          <div
            className={cn(
              "sticky bottom-0 z-10 -mx-1 grid gap-3 rounded-[14px] border bg-card px-5 py-4 shadow-floating",
              chosen.size === 0 && "hidden",
            )}
          >
            <ChangeError error={state.error} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="type-body" aria-live="polite">
                <span className="font-semibold">{chosen.size} chosen</span>
                {unpriced > 0
                  ? `, ${String(unpriced)} still ${unpriced === 1 ? "needs" : "need"} a price`
                  : ""}
              </p>
              <Button
                disabled={ready.length === 0 || state.isLoading}
                onClick={() => {
                  void add({ businessId, items: ready.slice(0, 300) }).then(
                    (result) => {
                      if (!result.data) return;
                      const { added } = result.data;
                      toast.success(
                        `${String(added)} ${added === 1 ? "product" : "products"} added`,
                      );
                      if (unpriced === 0 && ready.length <= 300)
                        router.push(base);
                      else
                        change((next) => {
                          for (const { name } of ready.slice(0, 300))
                            next.delete(name);
                        });
                    },
                  );
                }}
              >
                {state.isLoading
                  ? "Adding"
                  : `Add ${ready.length === 0 ? "" : `${String(ready.length)} `}${ready.length === 1 ? "product" : "products"}`}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
