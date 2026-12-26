import type { OtpSent } from "@omari/core";

import { router } from "expo-router";
import { useState } from "react";

import { failureText, phoneError } from "../lib/auth-form";
import { session } from "../lib/runtime";
import { CodeStep, FormLink, PasswordField, PhoneField } from "../ui/auth";
import { Banner, Button, Screen } from "../ui/kit";

/**
 * UI-SPEC 4.1 item 10. A phone this person has not used before is texted a
 * code and asked for it here. Signing in opens Home.
 */
export default function SignIn() {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [busy, setBusy] = useState(false);
  const [phoneProblem, setPhoneProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();

  /** Signs in, or asks for the code and returns its timing. */
  const signIn = async (code?: string): Promise<null | OtpSent> => {
    const timing = await session.signIn({
      password,
      phone,
      ...(code === undefined ? {} : { code }),
    });
    // Signed in: Home opens, and this screen keeps its place until it does.
    if (timing) setSent(timing);
    return timing;
  };
  const submit = () => {
    const invalid = phoneError(phone);
    setPhoneProblem(invalid);
    if (invalid) return;
    if (password === "") {
      setFailure("Enter your password.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    signIn()
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      centred
      title="Sign in"
      onBack={() => {
        if (sent) setSent(null);
        else router.back();
      }}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {sent ? (
        <>
          <CodeStep
            phone={phone}
            sent={sent}
            onCode={async (code) => {
              await signIn(code);
            }}
            onResend={async () => {
              const timing = await signIn();
              // Signed in without a code: nothing more to send.
              return timing ?? sent;
            }}
          />
        </>
      ) : (
        <>
          <PhoneField value={phone} onChange={setPhone} error={phoneProblem} />
          <PasswordField
            value={password}
            onChange={setPassword}
            onSubmit={submit}
          />
          <Button label="Sign in" busy={busy} onPress={submit} />
          <FormLink
            label="Forgot password?"
            onPress={() => {
              router.push("/reset-password");
            }}
          />
          <FormLink
            lead="New to Omari?"
            label="Create account"
            onPress={() => {
              router.replace("/sign-up");
            }}
          />
        </>
      )}
    </Screen>
  );
}
