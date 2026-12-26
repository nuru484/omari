"use client";

import { useState } from "react";

import { ProfileCard } from "@/components/profile";
import { ListSkeleton } from "@/components/skeletons";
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
    <ProfileCard
      title="Two-step sign-in"
      help="For you alone, in every business you work in."
    >
      <ListState
        error={security.error}
        loading={security.isLoading}
        onRetry={() => void security.refetch()}
        skeleton={<ListSkeleton bare rows={1} lines={2} end="switch" />}
      />
      <ChangeError error={state.error} />
      {on === undefined ? null : (
        <div className="flex items-start justify-between gap-4">
          <Label htmlFor="new-browser-code" className="type-body font-normal">
            Text me a 6-digit code whenever a browser I have not used before
            signs in with my password.
          </Label>
          <Switch
            id="new-browser-code"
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
    </ProfileCard>
  );
}
