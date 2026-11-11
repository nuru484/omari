"use client";

import {
  StaffSetupForm,
  type StaffRealm,
  StaffSignInForm,
} from "@/components/staff-auth";
import {
  useConsoleSetupMutation,
  useConsoleSignInMutation,
} from "@/redux/console-api";

const REALM: StaffRealm = {
  authenticatorName: "Omari Console",
  home: "/console",
  place: "The console",
  signInHref: "/console/sign-in",
  signInLabel: "Sign in to the console",
};

/** UI-SPEC 4.1 item 44: an operator's sign-in. */
export function ConsoleSignInForm() {
  const [signIn, { isLoading }] = useConsoleSignInMutation();
  return (
    <StaffSignInForm isLoading={isLoading} realm={REALM} signIn={signIn} />
  );
}

/** A new operator chooses their password with the one-time link they were given. */
export function ConsoleSetupForm() {
  const [setup, state] = useConsoleSetupMutation();
  return <StaffSetupForm realm={REALM} setup={setup} state={state} />;
}
