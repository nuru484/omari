"use client";

import { can, localPhone, type MembershipView, zPassword } from "@omari/core";
import { type SubmitEvent, useState } from "react";

import { EditActions, EditPart, saved } from "@/components/edit-part";
import {
  Browsers,
  DetailsForm,
  Facts,
  PasswordField,
  ProfilePage,
} from "@/components/profile";
import {
  useBrowsersQuery,
  useChangePasswordMutation,
  useMeQuery,
  useSignOutOtherBrowsersMutation,
} from "@/redux/auth-api";
import {
  useRemovePhotoMutation,
  useSaveMyProfileMutation,
  useSetPhotoMutation,
} from "@/redux/business-api";

import { SignInSecurity } from "./security";
import { roleWord, StepUp } from "./shared";

/** A new password, once a code texted to their own phone comes back. */
function PasswordForm({
  onChanged,
  onDone,
}: {
  onChanged: () => void;
  onDone: () => void;
}) {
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
    <>
      <form noValidate onSubmit={submit} className="grid gap-4">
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
        <EditActions
          busy={state.isLoading}
          disabled={typed === ""}
          error={state.error}
          save="Change password"
          onCancel={onDone}
        />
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
              saved("Your password is changed");
              onChanged();
              onDone();
            });
          }}
        />
      ) : null}
    </>
  );
}

/** The signed-in person's own record, in this business and on Omari. */
export function Profile({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const person = useMeQuery().data?.person;
  const browsers = useBrowsersQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [save, saving] = useSaveMyProfileMutation();
  const [setPhoto] = useSetPhotoMutation();
  const [removePhoto] = useRemovePhotoMutation();
  const [signOutOthers, signingOut] = useSignOutOtherBrowsersMutation();
  const phone = person ? localPhone(person.phone) : "";
  const refresh = () => void browsers.refetch();
  // Everyone else is named and pictured by whoever manages them.
  const mine = can(me, "profile.edit");
  return (
    <ProfilePage
      name={me.myName ?? phone}
      note={`${roleWord(me.role)} at ${me.name}`}
      photoUrl={me.myPhotoUrl}
      {...(mine
        ? {
            photo: {
              onRemove: async () => (await removePhoto({ businessId })).error,
              onSend: async (file: File) =>
                (await setPhoto({ businessId, file })).error,
            },
          }
        : {})}
    >
      <EditPart
        title="Your details"
        help={
          mine
            ? "Who you are in this business."
            : "Your name and photo are set by the owner or a manager."
        }
        editable={mine}
        view={
          <Facts
            rows={[
              { label: "Name", value: me.myName ?? "Not set" },
              ...(mine
                ? [{ label: "Email", value: me.myEmail ?? "Not added" }]
                : []),
              { label: "Phone number you sign in with", value: phone },
              { label: "Role", value: roleWord(me.role) },
              {
                label: "PIN that locks the app",
                value: me.hasPin ? "Set" : "Set it in the Omari app",
              },
            ]}
          />
        }
      >
        {(done) => (
          <DetailsForm
            name={me.myName ?? ""}
            email={me.myEmail ?? null}
            help="What your colleagues see beside your sales and in the staff list."
            error={saving.error}
            saving={saving.isLoading}
            onCancel={done}
            onSave={(details) => {
              void save({ businessId, ...details }).then((result) => {
                if (result.error) return;
                saved("Your details are saved");
                done();
              });
            }}
          />
        )}
      </EditPart>
      <EditPart
        action="Change"
        title="Password"
        help="We text a code to your phone first. Every other phone and browser is signed out."
        view={<Facts rows={[{ label: "Password", value: "••••••••" }]} />}
      >
        {(done) => <PasswordForm onChanged={refresh} onDone={done} />}
      </EditPart>
      <SignInSecurity />
      <Browsers
        browsers={browsers.data}
        error={browsers.error ?? signingOut.error}
        loading={browsers.isLoading}
        help="Browsers only. A new password signs you out of every phone too."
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
