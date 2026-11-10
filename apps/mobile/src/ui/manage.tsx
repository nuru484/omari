import type { BranchView, MemberRole, OtpSent } from "@omari/core";

import { useCallback, useEffect, useState } from "react";

import { failureCode, failureText } from "../lib/auth-form";
import { roleMeans, roleWord, type StaffInput } from "../lib/manage";
import { placeFor } from "../lib/onboarding";
import { manage, useLocal, useMemberships, usePerson } from "../lib/runtime";
import { activeStaff, listLocalStaff } from "../lib/staff";
import { Agree, Choice } from "./apply";
import { CodeStep } from "./auth";
import { Banner, Body, Field } from "./kit";

/** The business the signed-in member is working in, and their place in it. */
export function useBusiness() {
  const memberships = useMemberships();
  const { businessId } = placeFor(memberships ?? []);
  return memberships?.find((m) => m.businessId === businessId) ?? null;
}

/**
 * Whether whoever is active on this phone is the person signed in on it.
 * The server acts for the signed-in person, so anything beyond selling
 * (managing staff, phones and branches, changing a PIN, signing out) is
 * offered only to them: a colleague who took the phone over by their own
 * PIN sells, and nothing more. Before anyone has a PIN on the phone, the
 * signed-in person is the only one there.
 */
export function useActsAsSelf(): boolean {
  const business = useBusiness();
  const active = useLocal(activeStaff);
  const staff = useLocal(listLocalStaff);
  if (!business || staff === null) return false;
  if (staff.length === 0) return true;
  return active?.id === business.membershipId;
}

/**
 * Reads something from the server for a screen: null while it loads, a
 * sentence when it failed, and a way to read it again.
 */
export function useRemote<T>(read: () => Promise<T>, key: string) {
  const [data, setData] = useState<null | T>(null);
  const [problem, setProblem] = useState<string>();
  const reload = useCallback(
    () =>
      read().then(
        (value) => {
          setData(value);
          setProblem(undefined);
        },
        (error: unknown) => {
          setProblem(failureText(error));
        },
      ),
    // `read` is a new function each render; `key` says when it reads something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, problem, reload };
}

/**
 * Runs a sensitive change. When the server asks for a fresh code first
 * (design 6.2), one is texted to the signed-in person, and the change runs
 * again once they enter it.
 */
export function useStepUp() {
  const person = usePerson();
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [pending, setPending] = useState<(() => Promise<void>) | null>(null);

  /** Runs `change`; resolves false when a code is now needed instead. */
  const run = async (change: () => Promise<void>): Promise<boolean> => {
    try {
      await change();
      return true;
    } catch (error) {
      if (failureCode(error) !== "STEP_UP_REQUIRED") throw error;
      setSent(await manage.requestStepUp());
      setPending(() => change);
      return false;
    }
  };

  const prompt =
    sent && pending ? (
      <>
        <Body>
          This is a sensitive change. To confirm it is you, enter the code we
          sent to your own number.
        </Body>
        <CodeStep
          phone={person?.phone ?? ""}
          sent={sent}
          onCode={async (code) => {
            await manage.stepUp(code);
            await pending();
            setSent(null);
            setPending(null);
          }}
          onResend={manage.requestStepUp}
        />
      </>
    ) : null;
  return { prompt, run };
}

const ROLES: Exclude<MemberRole, "OWNER">[] = [
  "CASHIER",
  "STOCK_KEEPER",
  "MANAGER",
];

/**
 * Name, role and branches for someone being invited or changed, with what
 * each role can do in plain words (UI-SPEC 4.1 item 29).
 */
export function StaffFields({
  branches,
  onChange,
  roles = ROLES,
  value,
}: {
  branches: readonly BranchView[];
  onChange: (value: StaffInput) => void;
  /** The roles the person filling this in may give. */
  roles?: readonly Exclude<MemberRole, "OWNER">[];
  value: StaffInput;
}) {
  const open = branches.filter((branch) => branch.status === "OPEN");
  return (
    <>
      <Field
        label="Name"
        value={value.name}
        onChangeText={(name) => {
          onChange({ ...value, name });
        }}
        help="What you call them at work."
        autoCapitalize="words"
        maxLength={80}
      />
      <Choice
        label="Role"
        options={roles.map((role) => ({
          label: `${roleWord(role)}. ${roleMeans(role)}`,
          value: role,
        }))}
        value={value.role}
        onChange={(role) => {
          onChange({ ...value, role });
        }}
      />
      {open.length > 1 ? (
        <>
          <Agree
            checked={value.allBranches}
            label="Works in every branch"
            onChange={(allBranches) => {
              onChange({ ...value, allBranches });
            }}
          />
          {value.allBranches
            ? null
            : open.map((branch) => (
                <Agree
                  key={branch.id}
                  checked={value.branchIds.includes(branch.id)}
                  label={branch.name}
                  onChange={(on) => {
                    onChange({
                      ...value,
                      branchIds: on
                        ? [...value.branchIds, branch.id]
                        : value.branchIds.filter((id) => id !== branch.id),
                    });
                  }}
                />
              ))}
        </>
      ) : null}
    </>
  );
}

/** Why the form cannot be sent yet, or undefined when it can. */
export function staffProblem(value: StaffInput): string | undefined {
  if (value.name.trim().length < 2) return "Enter their name.";
  if (!value.allBranches && value.branchIds.length === 0)
    return "Choose at least one branch.";
  return undefined;
}

/** A failed read, with a way to try again. */
export function LoadProblem({
  onRetry,
  text,
}: {
  onRetry: () => void;
  text: string;
}) {
  return (
    <Banner
      tone="danger"
      text={text}
      actionLabel="Try again"
      onAction={onRetry}
    />
  );
}
