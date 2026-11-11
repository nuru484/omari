"use client";

import {
  StaffSetupForm,
  type StaffRealm,
  StaffSignInForm,
} from "@/components/staff-auth";
import { useBankSetupMutation, useBankSignInMutation } from "@/redux/bank-api";

const REALM: StaffRealm = {
  authenticatorName: "Omari Bank Access",
  home: "/bank",
  place: "Omari",
  signInHref: "/bank/sign-in",
  signInLabel: "Sign in",
};

/** UI-SPEC 4.11 item 266: a bank user's sign-in, with an authenticator always. */
export function BankSignInForm() {
  const [signIn, { isLoading }] = useBankSignInMutation();
  return (
    <StaffSignInForm isLoading={isLoading} realm={REALM} signIn={signIn} />
  );
}

/** A new bank user chooses their password with the one-time link Omari gave them. */
export function BankSetupForm() {
  const [setup, state] = useBankSetupMutation();
  return <StaffSetupForm realm={REALM} setup={setup} state={state} />;
}
