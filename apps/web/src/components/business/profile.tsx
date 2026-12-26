"use client";

import { localPhone, type MembershipView, zPassword } from "@omari/core";
import { type SubmitEvent, useState } from "react";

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
import {
  useBrowsersQuery,
  useChangePasswordMutation,
  useMeQuery,
  useSignOutOtherBrowsersMutation,
} from "@/redux/auth-api";
import { useRenameMyselfMutation } from "@/redux/business-api";

import { SignInSecurity } from "./security";
import { ChangeError, roleWord, StepUp } from "./shared";

/** A new password, once a code texted to their own phone comes back. */
function Password({ onChanged }: { onChanged: () => void }) {
  const [change, state] = useChangePasswordMutation();
  const [typed, setTyped] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<{ again?: string; first?: string }>(
    {},
  );
  const [confirming, setConfirming] = useState(false);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    state.reset();
    const checked = zPassword.safeParse(typed);
    const found = checked.success
      ? again === typed
        ? {}
        : { again: "The two passwords are not the same." }
      : { first: `${checked.error.issues[0]?.message ?? "Too short"}.` };
    setProblem(found);
    if (Object.keys(found).length === 0) setConfirming(true);
  };
  return (
    <ProfileCard
      title="Password"
      help="We text a code to your phone first. Every other phone and browser is signed out."
    >
      <form noValidate onSubmit={submit} className="grid gap-4">
        <ChangeError error={state.error} />
        {state.isSuccess ? (
          <Alert variant="success">
            <AlertDescription>Your password is changed.</AlertDescription>
          </Alert>
        ) : null}
        <PasswordField
          label="New password"
          help="At least 8 characters, with letters and a number. Not your mobile money PIN."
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
        <div>
          <Button type="submit" disabled={state.isLoading || typed === ""}>
            {state.isLoading ? "Saving" : "Change password"}
          </Button>
        </div>
      </form>
      {confirming ? (
        <StepUp
          onClose={() => {
            setConfirming(false);
          }}
          onConfirmed={() => {
            setConfirming(false);
            void change(typed).then((result) => {
              if (result.error) return;
              setTyped("");
              setAgain("");
              onChanged();
            });
          }}
        />
      ) : null}
    </ProfileCard>
  );
}

/** The signed-in person's own record, in this business and on Omari. */
export function Profile({ me }: { me: MembershipView }) {
  const person = useMeQuery().data?.person;
  const browsers = useBrowsersQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [rename, renaming] = useRenameMyselfMutation();
  const [signOutOthers, signingOut] = useSignOutOtherBrowsersMutation();
  const phone = person ? localPhone(person.phone) : "";
  const refresh = () => void browsers.refetch();
  return (
    <ProfilePage
      name={me.myName ?? phone}
      note={`${roleWord(me.role)} at ${me.name}`}
    >
      <ProfileCard title="Your details" help="Who you are in this business.">
        <NameForm
          key={me.myName}
          name={me.myName ?? ""}
          help="What your colleagues see beside your sales and in the staff list."
          error={renaming.error}
          saving={renaming.isLoading}
          onSave={(name) => void rename({ businessId: me.businessId, name })}
        />
        <Facts
          rows={[
            { label: "Phone number you sign in with", value: phone },
            { label: "Role", value: roleWord(me.role) },
            {
              label: "PIN for shared phones",
              value: me.hasPin ? "Set" : "Set it in the Omari app",
            },
          ]}
        />
      </ProfileCard>
      <Password onChanged={refresh} />
      <SignInSecurity />
      <Browsers
        browsers={browsers.data}
        error={browsers.error ?? signingOut.error}
        loading={browsers.isLoading}
        help="Browsers only. The shop's phones are under Phones."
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
