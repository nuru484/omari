"use client";

import { type OperatorView, zOperatorPassword } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, errorCode } from "@/components/business/shared";
import {
  Browsers,
  Facts,
  NameForm,
  PasswordField,
  ProfileCard,
  ProfilePage,
} from "@/components/profile";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useChangeOperatorPasswordMutation,
  useConsoleMeQuery,
  useOperatorBrowsersQuery,
  useRenameOperatorMutation,
  useSignOutOtherOperatorBrowsersMutation,
} from "@/redux/console-api";

import { Authenticator } from "./authenticator";

/** A new password: the old one, and a code when an authenticator is on. */
function Password({
  onChanged,
  twoFactor,
}: {
  onChanged: () => void;
  twoFactor: boolean;
}) {
  const codeId = useId();
  const [change, state] = useChangeOperatorPasswordMutation();
  const [old, setOld] = useState("");
  const [typed, setTyped] = useState("");
  const [again, setAgain] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<{ again?: string; first?: string }>(
    {},
  );
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = zOperatorPassword.safeParse(typed);
    const found = checked.success
      ? again === typed
        ? {}
        : { again: "The two passwords are not the same." }
      : { first: `${checked.error.issues[0]?.message ?? "Too short"}.` };
    setProblem(found);
    if (Object.keys(found).length > 0) return;
    const result = await change({
      newPassword: typed,
      password: old,
      ...(twoFactor ? { code } : {}),
    });
    setCode("");
    if (result.error) return;
    setOld("");
    setTyped("");
    setAgain("");
    onChanged();
  }
  return (
    <ProfileCard
      title="Password"
      help="Every other browser you are signed in on is signed out."
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        {/* A wrong password here is only that: there is no phone number to doubt. */}
        {errorCode(state.error) === "INVALID_CREDENTIALS" ? (
          <Alert variant="destructive">
            <AlertDescription>
              Your present password is not right.
            </AlertDescription>
          </Alert>
        ) : (
          <ChangeError error={state.error} />
        )}
        {state.isSuccess ? (
          <Alert variant="success">
            <AlertDescription>Your password is changed.</AlertDescription>
          </Alert>
        ) : null}
        <PasswordField
          autoComplete="current-password"
          label="Present password"
          value={old}
          onChange={setOld}
        />
        <PasswordField
          label="New password"
          help="At least 12 characters."
          value={typed}
          problem={problem.first}
          onChange={setTyped}
        />
        <PasswordField
          label="New password again"
          value={again}
          problem={problem.again}
          onChange={setAgain}
        />
        {twoFactor ? (
          <Field>
            <FieldLabel htmlFor={codeId}>Authenticator code</FieldLabel>
            <Input
              id={codeId}
              autoComplete="one-time-code"
              maxLength={11}
              placeholder="123456"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.trim());
              }}
            />
          </Field>
        ) : null}
        <div>
          <Button
            type="submit"
            disabled={
              state.isLoading ||
              old === "" ||
              typed === "" ||
              (twoFactor && code.length < 6)
            }
          >
            {state.isLoading ? "Saving" : "Change password"}
          </Button>
        </div>
      </form>
    </ProfileCard>
  );
}

/** The signed-in operator's own record. */
export function OperatorProfile({ operator }: { operator: OperatorView }) {
  const me = useConsoleMeQuery();
  const browsers = useOperatorBrowsersQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [rename, renaming] = useRenameOperatorMutation();
  const [signOutOthers, signingOut] = useSignOutOtherOperatorBrowsersMutation();
  const refresh = () => void browsers.refetch();
  return (
    <ProfilePage name={operator.name} note={operator.role}>
      <ProfileCard
        title="Your details"
        help="Who you are to the rest of the console."
      >
        <NameForm
          key={operator.name}
          name={operator.name}
          help="Shown in the list of operators."
          error={renaming.error}
          saving={renaming.isLoading}
          onSave={(name) => {
            void rename(name).then((result) => {
              if (!result.error) void me.refetch();
            });
          }}
        />
        <Facts
          rows={[
            { label: "Email you sign in with", value: operator.email },
            { label: "Role", value: operator.role },
          ]}
        />
      </ProfileCard>
      <Password onChanged={refresh} twoFactor={operator.twoFactor} />
      <Authenticator on={operator.twoFactor} />
      <Browsers
        browsers={browsers.data}
        error={browsers.error ?? signingOut.error}
        loading={browsers.isLoading}
        help="A sign-in to the console lasts twelve hours."
        onRetry={refresh}
        signingOut={signingOut.isLoading}
        onSignOutOthers={async () => {
          const { error } = await signOutOthers();
          refresh();
          return error;
        }}
      />
    </ProfilePage>
  );
}
