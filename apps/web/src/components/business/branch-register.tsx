"use client";

import {
  type BranchView,
  can,
  digitalAddressPlace,
  type GeoPoint,
  mapLink,
  type MembershipView,
  zDigitalAddress,
  zGeoPoint,
} from "@omari/core";
import { LocateFixed, MapPin } from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";

import { TableSkeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useBranchesQuery,
  useCloseBranchMutation,
  useLazyPlaceNearQuery,
  useSaveBranchMutation,
} from "@/redux/business-api";

import {
  type CallError,
  ChangeError,
  Confirm,
  errorCode,
  ListState,
} from "./shared";

/** A branch's spot, on a map small enough to sit in a form. */
function MapPreview({ point }: { point: GeoPoint }) {
  const reach = 0.0025;
  const box = [
    point.longitude - reach,
    point.latitude - reach,
    point.longitude + reach,
    point.latitude + reach,
  ].join(",");
  return (
    <iframe
      title="The branch on a map"
      className="bg-muted h-44 w-full rounded-md border"
      loading="lazy"
      referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin"
      src={`https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${String(point.latitude)},${String(point.longitude)}`}
    />
  );
}

/** Asks the browser where it is. Rejects with a sentence the form can show. */
const whereAmI = (): Promise<GeoPoint> =>
  new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        resolve({ latitude: coords.latitude, longitude: coords.longitude });
      },
      (refusal) => {
        reject(
          new Error(
            refusal.code === refusal.PERMISSION_DENIED
              ? "Your browser is not letting Omari see where you are. Allow location for this site, or type where the branch is."
              : "Could not find where you are. Try again, or type where the branch is.",
          ),
        );
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });

function BranchDialog({
  branch,
  businessId,
  onClose,
}: {
  branch: BranchView | null;
  businessId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [save, state] = useSaveBranchMutation();
  const [name, setName] = useState(branch?.name ?? "");
  const [location, setLocation] = useState(branch?.location ?? "");
  const [address, setAddress] = useState(branch?.digitalAddress ?? "");
  const [point, setPoint] = useState(branch?.point ?? null);
  const [near, setNear] = useState<null | string>(null);
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState<string>();
  const [placeNear] = useLazyPlaceNearQuery();
  const [problems, setProblems] = useState<{
    address?: string;
    location?: string;
    name?: string;
  }>({});

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = address.trim();
    const parsed = typed === "" ? null : zDigitalAddress.safeParse(typed);
    const found = {
      ...(name.trim().length < 2 ? { name: "Give the branch a name." } : {}),
      ...(location.trim().length < 2
        ? { location: "Say where it is, so you can be found." }
        : {}),
      ...(parsed && !parsed.success
        ? {
            address:
              "That is not a GhanaPost digital address. It looks like GA-183-8164: check it in the GhanaPostGPS app, or leave this empty.",
          }
        : {}),
    };
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    void save({
      businessId,
      input: {
        digitalAddress: parsed?.success ? parsed.data : null,
        location: location.trim(),
        name: name.trim(),
        point,
      },
      ...(branch ? { branchId: branch.id } : {}),
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  const locate = () => {
    setFinding(true);
    setNote(undefined);
    whereAmI()
      .then(async (found) => {
        const parsed = zGeoPoint.safeParse(found);
        if (!parsed.success) {
          setNote(
            "Your browser says you are outside Ghana. Type where the branch is instead.",
          );
          return;
        }
        setPoint(parsed.data);
        // The name is a help, not a need: the spot is kept without it.
        const place = (await placeNear(parsed.data)).data?.place ?? null;
        setNear(place);
        if (place)
          setLocation((typed) => (typed.trim() === "" ? place : typed));
      })
      .catch((error: unknown) => {
        setNote(error instanceof Error ? error.message : "Try again.");
      })
      .finally(() => {
        setFinding(false);
      });
  };
  const where = digitalAddressPlace(address);
  const field = (
    key: "address" | "location" | "name",
    label: string,
    value: string,
    set: (text: string) => void,
    extra: { help?: string; max: number; placeholder?: string },
  ) => (
    <Field {...(problems[key] ? { "data-invalid": true } : {})}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        value={value}
        maxLength={extra.max}
        placeholder={extra.placeholder}
        autoComplete="off"
        aria-invalid={problems[key] ? true : undefined}
        onChange={(event) => {
          set(event.target.value);
        }}
      />
      {problems[key] ? (
        <FieldError>{problems[key]}</FieldError>
      ) : extra.help ? (
        <FieldDescription>{extra.help}</FieldDescription>
      ) : null}
    </Field>
  );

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
              {branch ? "Change branch" : "Add a branch"}
            </DialogTitle>
          </DialogHeader>
          <ChangeError error={state.error} />
          {field("name", "Branch name", name, setName, {
            max: 120,
            placeholder: "Main shop",
          })}
          {field("location", "Where is it?", location, setLocation, {
            help: "The market, street or landmark, and the town.",
            max: 200,
            placeholder: "Makola Market, shed 14, Accra",
          })}
          <div className="grid gap-2">
            {point ? (
              <>
                <MapPreview point={point} />
                <p
                  className="type-help text-success flex items-start gap-2 font-semibold"
                  aria-live="polite"
                >
                  <MapPin className="mt-0.5 size-4 flex-none" aria-hidden />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {near
                      ? `Pinned on the map, near ${near}.`
                      : "Pinned on the map."}
                  </span>
                </p>
              </>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={finding}
                onClick={locate}
              >
                <LocateFixed aria-hidden />
                {finding
                  ? "Finding you"
                  : point
                    ? "Pin where I am now instead"
                    : "Use my current location"}
              </Button>
              {point ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setPoint(null);
                    setNear(null);
                  }}
                >
                  Remove the pin
                </Button>
              ) : null}
            </div>
            {note ? (
              <p className="type-help text-destructive" role="alert">
                {note}
              </p>
            ) : (
              <p className="type-help">
                Press it while you are at the branch. It saves the exact spot,
                so you can be found.
              </p>
            )}
          </div>
          {field(
            "address",
            "GhanaPost digital address (if it has one)",
            address,
            setAddress,
            {
              help: where
                ? `This address is in ${[where.district, where.region].filter(Boolean).join(", ")}.`
                : "From the GhanaPostGPS app: two letters, then seven or eight digits.",
              max: 14,
              placeholder: "GA-183-8164",
            },
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Action =
  | { branch: BranchView | null; kind: "edit" }
  | { branch: BranchView; kind: "close" };

/** UI-SPEC 4.1 item 41: where the business sells from. Only the Owner changes it. */
export function BranchRegister({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const branches = useBranchesQuery(businessId);
  const [closeBranch] = useCloseBranchMutation();
  const [action, setAction] = useState<Action | null>(null);
  const manages = can(me.role, "branch.manage");
  const close = () => {
    setAction(null);
  };

  const takesQr = can(me.role, "sale.collect_digital");
  const actions = (branch: BranchView) =>
    branch.status !== "OPEN" ? null : (
      <div className="flex flex-wrap gap-1">
        {takesQr ? (
          <ButtonLink
            variant="ghost"
            size="sm"
            href={`/app/b/${businessId}/branches/${branch.id}/qr`}
          >
            Shop QR
          </ButtonLink>
        ) : null}
        {manages ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAction({ branch, kind: "edit" });
              }}
            >
              Change
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={() => {
                setAction({ branch, kind: "close" });
              }}
            >
              Close
            </Button>
          </>
        ) : null}
      </div>
    );
  // No column for actions when no row has any.
  const acts =
    (takesQr || manages) &&
    (branches.data ?? []).some((branch) => branch.status === "OPEN");
  const onMap = (branch: BranchView) =>
    branch.point ? (
      <a
        href={mapLink(branch.point)}
        target="_blank"
        rel="noreferrer"
        className="type-help inline-flex items-center gap-1 underline underline-offset-4"
      >
        <MapPin className="size-3.5" aria-hidden />
        On the map
      </a>
    ) : null;
  const status = (branch: BranchView) =>
    branch.status === "CLOSED" ? (
      <Badge variant="secondary">Closed</Badge>
    ) : (
      <Badge variant="success">Open</Badge>
    );

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="sr-only">Branches</h1>
          {manages ? (
            <Button
              onClick={() => {
                setAction({ branch: null, kind: "edit" });
              }}
            >
              Add a branch
            </Button>
          ) : null}
        </div>
        <p className="type-help max-w-prose">
          The places you sell from. Each has its own stock and its own phones.
        </p>
      </div>
      <ListState
        error={branches.error}
        loading={branches.isLoading}
        onRetry={() => void branches.refetch()}
        skeleton={
          <TableSkeleton
            columns={[
              "Branch",
              "Where",
              "Digital address",
              "Status",
              "Actions",
            ]}
            end="badge"
            rows={4}
          />
        }
      />
      {branches.data ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {branches.data.map((branch) => (
              <li key={branch.id} className="list-line grid gap-2">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {branch.name}
                </p>
                <p className="type-help [overflow-wrap:anywhere]">
                  {[branch.location, branch.digitalAddress]
                    .filter(Boolean)
                    .join(". ")}
                </p>
                {onMap(branch)}
                <div>{status(branch)}</div>
                {actions(branch)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Branch</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>Digital address</TableHead>
                <TableHead>Status</TableHead>
                {acts ? <TableHead>Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.data.map((branch) => (
                <TableRow key={branch.id}>
                  <TableCell className="max-w-[40%]">
                    <span
                      title={branch.name}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {branch.name}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span
                      title={branch.location ?? ""}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {branch.location}
                    </span>
                    {onMap(branch)}
                  </TableCell>
                  <TableCell className="type-identifier whitespace-nowrap">
                    {branch.digitalAddress}
                  </TableCell>
                  <TableCell>{status(branch)}</TableCell>
                  {acts ? (
                    <TableCell>
                      <div className="-ml-2.5">{actions(branch)}</div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}

      {action?.kind === "edit" ? (
        <BranchDialog
          branch={action.branch}
          businessId={businessId}
          onClose={close}
        />
      ) : null}
      {action?.kind === "close" ? (
        <Confirm
          title={`Close ${action.branch.name}?`}
          confirmLabel="Close branch"
          destructive
          onClose={close}
          onConfirm={async (): Promise<CallError> => {
            const result = await closeBranch({
              branchId: action.branch.id,
              businessId,
            });
            // The catalogue's sentence already says what stands in the way.
            return errorCode(result.error) ? result.error : undefined;
          }}
        >
          A closed branch cannot sell or hold stock, and stays closed. It must
          hold no stock and have no phones, and another branch must stay open.
        </Confirm>
      ) : null}
    </section>
  );
}
