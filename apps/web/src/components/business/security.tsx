"use client";

import { useState } from "react";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  useChangeSignInSecurityMutation,
  useSignInSecurityQuery,
} from "@/redux/auth-api";

import { ChangeError, ListState, StepUp } from "./shared";

/**
 * What a person is asked for when they sign in on the web: their own
 * choice, for every business they work in. Asking for less takes a code.
 */
export function SignInSecurity() {
  const security = useSignInSecurityQuery();
  const [change, state] = useChangeSignInSecurityMutation();
  const [confirming, setConfirming] = useState(false);
  const on = security.data?.codeOnNewBrowser;
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Security</h1>
        <p className="type-help max-w-[60ch]">
          How you sign in on the web. This is for you alone, not your staff.
        </p>
      </div>
      <ListState
        error={security.error}
        loading={security.isLoading}
        onRetry={() => void security.refetch()}
      />
      <ChangeError error={state.error} />
      {on === undefined ? null : (
        <div className="panel flex max-w-2xl items-start justify-between gap-4">
          <div className="grid min-w-0 gap-1">
            <Label htmlFor="new-browser-code" className="type-section-title">
              Two-step sign-in
            </Label>
            <p id="new-browser-help" className="type-help">
              Text me a 6-digit code whenever a browser I have not used before
              signs in with my password.
            </p>
          </div>
          <Switch
            id="new-browser-code"
            aria-describedby="new-browser-help"
            checked={on}
            disabled={state.isLoading}
            onCheckedChange={(next) => {
              if (next) void change({ codeOnNewBrowser: true });
              else setConfirming(true);
            }}
          />
        </div>
      )}
      {confirming ? (
        <StepUp
          onClose={() => {
            setConfirming(false);
          }}
          onConfirmed={() => {
            setConfirming(false);
            void change({ codeOnNewBrowser: false });
          }}
        />
      ) : null}
    </section>
  );
}
