"use client";

import {
  can,
  type CatalogueStatus,
  type MembershipView,
  type ProductRow,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import {
  type CallError,
  Confirm,
  ListState,
  Pager,
} from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type ProductFilter,
  useArchiveProductMutation,
  useCategoriesQuery,
  useProductsQuery,
  useRecipesQuery,
} from "@/redux/catalogue-api";

import { KIND_WORDS, NativeSelect, priceRange, Thumb } from "./shared";

/**
 * UI-SPEC 4.2 item 77: the products of a business by name, found by part
 * of a name or a whole barcode, by category and by whether they are
 * archived. Whoever may change the catalogue can archive several at once.
 */
export function ProductRegister({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const manages = can(me.role, "catalogue.manage");
  const base = `/app/b/${businessId}/products`;
  const [typed, setTyped] = useState("");
  const [filter, setFilter] = useState<ProductFilter>({});
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const found = useProductsQuery({ businessId, ...filter });
  const categories = useCategoriesQuery(businessId);
  // Recipes are offered only once something is made to order: a shop that
  // makes nothing never sees them.
  const recipes = useRecipesQuery({ businessId });
  const recipesBase = `/app/b/${businessId}`;
  const [archive] = useArchiveProductMutation();
  const rows = found.data?.products ?? [];
  const status: CatalogueStatus = filter.status ?? "ACTIVE";
  const categoryName = (row: ProductRow) =>
    categories.data?.find((category) => category.id === row.categoryId)?.name;

  /** A new filter starts again from the first page, with nothing ticked. */
  const narrow = (change: (now: ProductFilter) => ProductFilter) => {
    const { after: _page, ...rest } = filter;
    setFilter(change(rest));
    setChosen(new Set());
  };
  const search = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    narrow(({ search: _old, ...rest }) =>
      typed.trim() ? { ...rest, search: typed.trim() } : rest,
    );
  };
  const tick = (productId: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(productId);
    else next.delete(productId);
    setChosen(next);
  };
  const archiveChosen = async (): Promise<CallError> => {
    for (const productId of chosen) {
      const result = await archive({ archived: true, businessId, productId });
      if (result.error) return result.error;
    }
    setChosen(new Set());
    return undefined;
  };
  const select = (row: ProductRow) =>
    manages && status === "ACTIVE" ? (
      <Checkbox
        aria-label={`Select ${row.name}`}
        checked={chosen.has(row.id)}
        onCheckedChange={(on) => {
          tick(row.id, on);
        }}
      />
    ) : null;

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="type-page-title">Products</h1>
          <div className="flex flex-wrap gap-2">
            <ButtonLink variant="outline" href={`${base}/categories`}>
              Categories
            </ButtonLink>
            {(recipes.data?.recipes.length ?? 0) > 0 ? (
              <ButtonLink variant="outline" href={`${recipesBase}/recipes`}>
                Recipes
              </ButtonLink>
            ) : null}
            {manages ? (
              <>
                <ButtonLink variant="outline" href={`${base}/import`}>
                  Import
                </ButtonLink>
                <ButtonLink href={`${base}/new`}>Add a product</ButtonLink>
              </>
            ) : null}
          </div>
        </div>
        <p className="type-help max-w-prose">
          What you sell, with its prices and barcodes. Phones get a change the
          next time they sync.
        </p>
      </div>
      <form
        onSubmit={search}
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end"
      >
        <Field>
          <FieldLabel htmlFor={`${id}-search`}>Name or barcode</FieldLabel>
          <Input
            placeholder="Name or barcode"
            id={`${id}-search`}
            type="search"
            value={typed}
            maxLength={120}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
          <NativeSelect
            id={`${id}-category`}
            value={filter.categoryId ?? ""}
            onChange={(event) => {
              const categoryId = event.target.value;
              narrow(({ categoryId: _old, ...rest }) =>
                categoryId ? { ...rest, categoryId } : rest,
              );
            }}
          >
            <option value="">All categories</option>
            <option value="none">No category</option>
            {(categories.data ?? []).map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Show"
      >
        {(["ACTIVE", "ARCHIVED"] as const).map((option) => (
          <Button
            key={option}
            size="sm"
            variant={status === option ? "default" : "outline"}
            aria-pressed={status === option}
            onClick={() => {
              narrow(({ status: _old, ...rest }) =>
                option === "ARCHIVED" ? { ...rest, status: option } : rest,
              );
            }}
          >
            {option === "ACTIVE" ? "In use" : "Archived"}
          </Button>
        ))}
        {chosen.size > 0 ? (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Archive {chosen.size} selected
          </Button>
        ) : null}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? filter.search || filter.categoryId || filter.status
              ? "No product matches. Try another name, or all categories."
              : manages
                ? "No products yet. Add the first thing you sell."
                : "No products yet."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="flex items-start gap-3 border-b pb-3">
                {select(row)}
                <Thumb imageUrl={row.imageUrl} name={row.name} />
                <div className="grid min-w-0 gap-1">
                  <Link
                    href={`${base}/${row.id}`}
                    className="type-body font-semibold underline underline-offset-4 [overflow-wrap:anywhere]"
                  >
                    {row.name}
                  </Link>
                  <p className="type-body">{priceRange(row)}</p>
                  <p className="type-help [overflow-wrap:anywhere]">
                    {categoryName(row) ?? "No category"}
                    {row.variants > 1
                      ? `, ${String(row.variants)} variants`
                      : ""}
                  </p>
                  {row.kind !== "STOCKED" ? (
                    <div>
                      <Badge variant="outline">{KIND_WORDS[row.kind]}</Badge>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                {manages && status === "ACTIVE" ? (
                  <TableHead className="w-10">
                    <span className="sr-only">Select</span>
                  </TableHead>
                ) : null}
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Variants</TableHead>
                <TableHead>Price</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  {manages && status === "ACTIVE" ? (
                    <TableCell>{select(row)}</TableCell>
                  ) : null}
                  <TableCell className="max-w-[45%]">
                    <div className="flex items-center gap-3">
                      <Thumb imageUrl={row.imageUrl} name={row.name} />
                      <div className="grid min-w-0 gap-1">
                        <Link
                          href={`${base}/${row.id}`}
                          title={row.name}
                          className="line-clamp-2 font-semibold whitespace-normal underline underline-offset-4 [overflow-wrap:anywhere]"
                        >
                          {row.name}
                        </Link>
                        {row.kind !== "STOCKED" ? (
                          <div>
                            <Badge variant="outline">
                              {KIND_WORDS[row.kind]}
                            </Badge>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                    {categoryName(row) ?? ""}
                  </TableCell>
                  <TableCell>{row.variants}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {priceRange(row)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        after={filter.after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the first", more: "More products" }}
        onPage={(after) => {
          const { after: _old, ...rest } = filter;
          setFilter(after ? { ...rest, after } : rest);
          setChosen(new Set());
        }}
      />
      {confirming ? (
        <Confirm
          title={`Archive ${String(chosen.size)} ${chosen.size === 1 ? "product" : "products"}?`}
          confirmLabel="Archive"
          onConfirm={archiveChosen}
          onClose={() => {
            setConfirming(false);
          }}
        >
          They leave the lists people sell and count from. Their history and
          stock are kept, and each can be brought back.
        </Confirm>
      ) : null}
    </section>
  );
}
