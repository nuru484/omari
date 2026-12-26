"use client";

import { PageBody } from "@/components/page-skeletons";
import { can, type CategoryView, type MembershipView } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import {
  type CallError,
  ChangeError,
  Confirm,
  errorCode,
  ListState,
} from "@/components/business/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useCategoriesQuery,
  useCreateCategoryMutation,
  useOrderCategoriesMutation,
  useRemoveCategoryMutation,
  useRenameCategoryMutation,
} from "@/redux/catalogue-api";

/** Adds a category, or renames the one given. */
function NameDialog({
  businessId,
  category,
  onClose,
}: {
  businessId: string;
  category: CategoryView | null;
  onClose: () => void;
}) {
  const id = useId();
  const [create, creating] = useCreateCategoryMutation();
  const [rename, renaming] = useRenameCategoryMutation();
  const [name, setName] = useState(category?.name ?? "");
  const [problem, setProblem] = useState<string>();
  const error: CallError = creating.error ?? renaming.error;
  const taken = errorCode(error) === "NAME_TAKEN";

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      setProblem("Give the category a name.");
      return;
    }
    setProblem(undefined);
    const sent = category
      ? rename({ businessId, categoryId: category.id, name })
      : create({ businessId, name });
    void sent.then((result) => {
      if (!result.error) onClose();
    });
  };
  const shown =
    problem ?? (taken ? "You already have a category with that name." : null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {category ? "Rename category" : "Add a category"}
            </DialogTitle>
          </DialogHeader>
          {taken ? null : <ChangeError error={error} />}
          <Field {...(shown ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="Beverages"
              id={`${id}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              aria-invalid={shown ? true : undefined}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            {shown ? <FieldError>{shown}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              disabled={creating.isLoading || renaming.isLoading}
            >
              {category ? "Save name" : "Add category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Open =
  | { category: CategoryView | null; kind: "name" }
  | { category: CategoryView; kind: "remove" };

/**
 * UI-SPEC 4.2 item 80: the business's categories in its own order.
 *
 * ponytail: the order is changed with Move up and Move down, which work by
 * keyboard and by thumb; dragging can join them if the list grows long.
 */
export function Categories({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const manages = can(me, "catalogue.manage") && me.status === "APPROVED";
  const categories = useCategoriesQuery(businessId);
  const [order, ordering] = useOrderCategoriesMutation();
  const [remove] = useRemoveCategoryMutation();
  const [open, setOpen] = useState<null | Open>(null);
  const rows = categories.data ?? [];
  const close = () => {
    setOpen(null);
  };
  const move = (from: number, by: -1 | 1) => {
    const ids = rows.map((row) => row.id);
    const [moved] = ids.splice(from, 1);
    if (moved === undefined) return;
    ids.splice(from + by, 0, moved);
    void order({ businessId, ids });
  };

  return (
    <section className="grid gap-4">
      <p className="type-help">
        <ButtonLink
          variant="link"
          size="sm"
          href={`/app/b/${businessId}/products`}
        >
          All products
        </ButtonLink>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid gap-1">
          <h1 className="sr-only">Categories</h1>
          <p className="type-help max-w-prose">
            Shelves for your products, in the order your staff see them.
          </p>
        </div>
        {manages ? (
          <Button
            onClick={() => {
              setOpen({ category: null, kind: "name" });
            }}
          >
            Add a category
          </Button>
        ) : null}
      </div>
      <ChangeError error={ordering.error} />
      <ListState
        error={categories.error}
        loading={categories.isLoading}
        onRetry={() => void categories.refetch()}
        empty={
          categories.data && rows.length === 0
            ? "No categories yet. Products work without them."
            : undefined
        }
        skeleton={<PageBody of="products/categories" />}
      />
      <ol className="grid gap-3">
        {rows.map((row, at) => (
          <li
            key={row.id}
            className="list-line flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          >
            <div className="grid min-w-0 gap-0.5">
              <p className="type-body font-semibold [overflow-wrap:anywhere]">
                {row.name}
              </p>
              <p className="type-help">
                {row.products} {row.products === 1 ? "product" : "products"}
              </p>
            </div>
            {manages ? (
              <div className="flex flex-wrap gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={at === 0 || ordering.isLoading}
                  aria-label={`Move ${row.name} up`}
                  onClick={() => {
                    move(at, -1);
                  }}
                >
                  Move up
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={at === rows.length - 1 || ordering.isLoading}
                  aria-label={`Move ${row.name} down`}
                  onClick={() => {
                    move(at, 1);
                  }}
                >
                  Move down
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setOpen({ category: row, kind: "name" });
                  }}
                >
                  Rename
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setOpen({ category: row, kind: "remove" });
                  }}
                >
                  Remove
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {open?.kind === "name" ? (
        <NameDialog
          businessId={businessId}
          category={open.category}
          onClose={close}
        />
      ) : null}
      {open?.kind === "remove" ? (
        <Confirm
          title={`Remove ${open.category.name}?`}
          confirmLabel="Remove"
          destructive
          onConfirm={() =>
            remove({ businessId, categoryId: open.category.id }).then(
              (result) => result.error,
            )
          }
          onClose={close}
        >
          {open.category.products === 0
            ? "No product is in it."
            : `Its ${String(open.category.products)} ${open.category.products === 1 ? "product stays" : "products stay"}, with no category.`}
        </Confirm>
      ) : null}
    </section>
  );
}
