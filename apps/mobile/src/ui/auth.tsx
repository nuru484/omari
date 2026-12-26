import { type OtpPurpose, type OtpSent, zPhone } from "@omari/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";

import {
  failureCode,
  failureText,
  localPhone,
  passwordError,
  phoneError,
  secondsUntil,
} from "../lib/auth-form";
import { session } from "../lib/runtime";
import { Eye, EyeOff } from "./icons";
import { Banner, Body, Button, DigitBoxes, Field, Screen } from "./kit";
import { Text } from "./text";
import { color, font, touch } from "./theme";

/** A typed number as people say it, for "we sent a code to ...". */
const spoken = (typed: string): string => {
  const parsed = zPhone.safeParse(typed);
  return parsed.success ? localPhone(parsed.data) : typed;
};

export function PhoneField({
  error,
  help,
  onChange,
  onSubmit,
  value,
}: {
  error?: string | undefined;
  help?: string;
  onChange: (text: string) => void;
  onSubmit?: () => void;
  value: string;
}) {
  return (
    <Field
      label="Phone number"
      value={value}
      onChangeText={onChange}
      error={error}
      {...(help ? { help } : {})}
      placeholder="024 123 4567"
      keyboardType="phone-pad"
      autoComplete="tel"
      textContentType="telephoneNumber"
      returnKeyType="next"
      maxLength={20}
      {...(onSubmit ? { onSubmitEditing: onSubmit } : {})}
    />
  );
}

/** A password with a way to see what was typed: small keys make mistakes. */
export function PasswordField({
  error,
  fresh = false,
  label = "Password",
  onChange,
  onSubmit,
  value,
}: {
  error?: string | undefined;
  /** A password being chosen, so the phone may offer to save it. */
  fresh?: boolean;
  label?: string;
  onChange: (text: string) => void;
  onSubmit?: () => void;
  value: string;
}) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <Field
      label={label}
      value={value}
      onChangeText={onChange}
      error={error}
      {...(fresh
        ? { help: "At least 8 characters, with letters and a number." }
        : {})}
      secureTextEntry={!shown}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={fresh ? "new-password" : "current-password"}
      textContentType={fresh ? "newPassword" : "password"}
      maxLength={128}
      {...(onSubmit ? { onSubmitEditing: onSubmit } : {})}
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? "Hide password" : "Show password"}
          onPress={() => {
            setShown((now) => !now);
          }}
          style={s.eye}
        >
          <Icon size={22} color={color.muted} />
        </Pressable>
      }
    />
  );
}

/** A quiet way to somewhere else, under a form. */
export function FormLink({
  label,
  lead,
  onPress,
}: {
  label: string;
  /** What it is for, before the words that are pressed. */
  lead?: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={s.link}>
      <Text style={s.lead}>
        {lead ? `${lead} ` : ""}
        <Text style={s.linkWords}>{label}</Text>
      </Text>
    </Pressable>
  );
}

/**
 * The six-digit code: filled from the text message where the phone offers
 * it, sent on the sixth digit, and asked for again once the timer runs out.
 */
export function CodeStep({
  onCode,
  onResend,
  phone,
  sent,
}: {
  /** Uses the code. A rejection is shown under the field. */
  onCode: (code: string) => Promise<void>;
  onResend: () => Promise<OtpSent>;
  phone: string;
  sent: OtpSent;
}) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<"checking" | "idle" | "sending">("idle");
  const [error, setError] = useState<string>();
  const [timing, setTiming] = useState(sent);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const wait = secondsUntil(timing.resendAt, now);

  const submit = (value: string) => {
    setState("checking");
    setError(undefined);
    onCode(value)
      .catch((failure: unknown) => {
        setError(failureText(failure));
        setCode("");
      })
      .finally(() => {
        setState("idle");
      });
  };
  const resend = () => {
    setState("sending");
    setError(undefined);
    onResend()
      .then(setTiming, (failure: unknown) => {
        setError(failureText(failure));
      })
      .finally(() => {
        setState("idle");
      });
  };

  return (
    <>
      <Text style={s.lead}>
        {`Enter the 6-digit code we sent to ${spoken(phone).replaceAll(" ", "\u00a0")}`}
      </Text>
      <DigitBoxes
        label="Code"
        value={code}
        onChange={setCode}
        onFull={submit}
        error={error}
        busy={state === "checking"}
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
      />
      {state === "checking" ? (
        <Body muted>Checking the code</Body>
      ) : wait > 0 ? (
        <Body
          muted
        >{`New code in ${String(wait)} ${wait === 1 ? "second" : "seconds"}`}</Body>
      ) : (
        <Button
          tone="text"
          label="Send the code again"
          busy={state === "sending"}
          onPress={resend}
        />
      )}
      <Body muted>Omari will never ask for your mobile money PIN.</Body>
    </>
  );
}

type Step = "code" | "password" | "phone";

/**
 * Phone number, then the code texted to it, then a new password: the shape
 * of both creating an account and resetting a password (UI-SPEC 4.1, items
 * 7 to 9 and 11).
 */
export function PhoneCodePassword({
  finish,
  finishLabel,
  phoneHelp,
  purpose,
  title,
}: {
  /** The last call, with a code already checked. */
  finish: (input: {
    code: string;
    password: string;
    phone: string;
  }) => Promise<void>;
  finishLabel: string;
  phoneHelp: string;
  purpose: OtpPurpose;
  title: string;
}) {
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string>();
  const [failure, setFailure] = useState<{
    code: string | undefined;
    text: string;
  }>();

  const fail = (error: unknown) => {
    setFailure({ code: failureCode(error), text: failureText(error) });
  };
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setFailure(undefined);
    setFieldError(undefined);
    work()
      .catch(fail)
      .finally(() => {
        setBusy(false);
      });
  };

  const sendCode = () => {
    const invalid = phoneError(phone);
    if (invalid) {
      setFieldError(invalid);
      return;
    }
    run(async () => {
      setSent(await session.sendCode(phone, purpose));
      setStep("code");
    });
  };
  const submit = () => {
    const invalid = passwordError(password);
    if (invalid) {
      setFieldError(invalid);
      return;
    }
    run(async () => {
      try {
        await finish({ code, password, phone });
      } catch (error) {
        // The code ran out while the password was being chosen: start again.
        if (failureCode(error)?.startsWith("OTP_")) setStep("phone");
        throw error;
      }
    });
  };

  return (
    <Screen
      centred
      title={title}
      onBack={() => {
        if (step === "phone") router.back();
        else setStep("phone");
      }}
    >
      {failure ? (
        <Banner
          tone="danger"
          text={failure.text}
          {...(failure.code === "PHONE_TAKEN"
            ? {
                actionLabel: "Sign in",
                onAction: () => {
                  router.replace("/sign-in");
                },
              }
            : {})}
        />
      ) : null}
      {step === "phone" ? (
        <>
          <PhoneField
            value={phone}
            onChange={setPhone}
            onSubmit={sendCode}
            error={fieldError}
            help={phoneHelp}
          />
          <Button label="Send code" busy={busy} onPress={sendCode} />
          <FormLink
            lead="Have an account?"
            label="Sign in"
            onPress={() => {
              router.replace("/sign-in");
            }}
          />
        </>
      ) : step === "code" && sent ? (
        <CodeStep
          phone={phone}
          sent={sent}
          onCode={async (typed) => {
            await session.checkCode(phone, purpose, typed);
            setCode(typed);
            setStep("password");
          }}
          onResend={() => session.sendCode(phone, purpose)}
        />
      ) : (
        <>
          <PasswordField
            fresh
            label="New password"
            value={password}
            onChange={setPassword}
            onSubmit={submit}
            error={fieldError}
          />
          <Button label={finishLabel} busy={busy} onPress={submit} />
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  eye: {
    flex: 1,
    width: touch,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { minHeight: touch, alignItems: "center", justifyContent: "center" },
  lead: { fontSize: font.body, color: color.muted, textAlign: "center" },
  linkWords: { fontSize: font.body, fontWeight: "700", color: color.link },
});
