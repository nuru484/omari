import type { BranchView, MemberRole, OtpSent } from "@omari/core";

import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { failureCode, failureText } from "../lib/auth-form";
import { keepAnswer, lastAnswer } from "../lib/kept";
import { roleMeans, roleWord, type StaffInput } from "../lib/manage";
import { placeFor } from "../lib/onboarding";
import { manage, useMemberships, usePerson } from "../lib/runtime";
import { Agree, Choice } from "./apply";
import { CodeStep } from "./auth";
import { Banner, Body, Field } from "./kit";
import { toast } from "./toast";

/** The business the signed-in member is working in, and their place in it. */
export function useBusiness() {
  const memberships = useMemberships();
  const { businessId } = placeFor(memberships ?? []);
  return memberships?.find((m) => m.businessId === businessId) ?? null;
}

const SAY_AGAIN_MS = 60_000;
let saidAt = 0;
/** Said once a minute at most, not on every page opened with no internet. */
function sayNotFresh() {
  if (Date.now() - saidAt < SAY_AGAIN_MS) return;
  saidAt = Date.now();
  toast("Omari did not answer. This is what was last read.", "info");
}

/**
 * Reads something from the server for a screen: null while it loads, a
 * sentence when it failed, and a way to read it again.
 */
export function useRemote<T>(
  read: () => Promise<T>,
  key: string,
  {
    again = false,
    keep,
  }: {
    /** Read once more each time the screen is come back to. */
    again?: boolean;
    /**
     * The page's own name: its last answer is shown at once when it is
     * opened again, while a new one is read. Never for a form that fills
     * itself from what was read, which would start from old values.
     */
    keep?: string;
  } = {},
) {
  const kept = keep === undefined ? null : `${keep}|${key}`;
  const known = () =>
    kept === null ? null : ((lastAnswer(kept) as T | undefined) ?? null);
  const [data, setData] = useState<null | T>(known);
  const [problem, setProblem] = useState<string>();
  // Asked about something else: what was last heard of that, if anything.
  const [shownFor, setShownFor] = useState(key);
  if (shownFor !== key) {
    setShownFor(key);
    const last = known();
    if (last !== null) setData(last);
  }
  // Only the newest question's answer is shown, whichever comes back last.
  const asked = useRef(0);
  const reload = useCallback(
    () => {
      const turn = (asked.current += 1);
      return read().then(
        (value) => {
          if (turn !== asked.current) return;
          if (kept !== null) keepAnswer(kept, value);
          setData(value);
          setProblem(undefined);
        },
        (error: unknown) => {
          if (turn !== asked.current) return;
          // With no network, what this page last showed stands.
          if (failureCode(error) === "OFFLINE" && known() !== null) {
            setProblem(undefined);
            sayNotFresh();
          } else setProblem(failureText(error));
        },
      );
    },
    // `read` is a new function each render; `key` says when it reads something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  // One of the two reads it as the screen opens, never both.
  useFocusEffect(
    useCallback(() => {
      if (again) void reload();
    }, [again, reload]),
  );
  useEffect(() => {
    if (!again) void reload();
  }, [again, reload]);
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
        <Body>Confirm it is you.</Body>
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
