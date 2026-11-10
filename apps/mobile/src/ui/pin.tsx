import { PIN_MAX_TRIES, zPin } from "@omari/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { failureText } from "../lib/auth-form";
import { roleWord } from "../lib/manage";
import {
  canUseBiometrics,
  chooseBiometrics,
  prefersBiometrics,
  unlock,
  unlockByBiometrics,
  useLocal,
} from "../lib/runtime";
import { activeStaff, listLocalStaff, type LocalStaff } from "../lib/staff";
import { confirm } from "./confirm";
import { Banner, Body, Button, Field, Loading, Row, Screen } from "./kit";
import { space } from "./theme";

/** Six digits, hidden as they are typed. */
export function PinField({
  error,
  label,
  onChange,
  onFull,
  value,
}: {
  error?: string | undefined;
  label: string;
  onChange: (pin: string) => void;
  /** Called with the sixth digit, so nobody hunts for a button. */
  onFull?: (pin: string) => void;
  value: string;
}) {
  return (
    <Field
      label={label}
      value={value}
      onChangeText={(text) => {
        const digits = text.replace(/\D/g, "").slice(0, 6);
        onChange(digits);
        if (digits.length === 6) onFull?.(digits);
      }}
      error={error}
      keyboardType="number-pad"
      secureTextEntry
      maxLength={6}
      autoComplete="off"
      textContentType="none"
    />
  );
}

/**
 * Chooses a PIN: typed twice, and refused when it is one a stranger would
 * try first (UI-SPEC 4.1 item 25).
 */
export function ChoosePin({
  onChosen,
  submitLabel,
}: {
  /** Saves the PIN. A rejection is shown above the fields. */
  onChosen: (pin: string) => Promise<void>;
  submitLabel: string;
}) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<{ again?: string; pin?: string }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = () => {
    const parsed = zPin.safeParse(pin);
    const found = {
      ...(parsed.success
        ? {}
        : {
            pin:
              pin.length < 6
                ? "A PIN is six digits."
                : "That PIN is too easy to guess. Choose another.",
          }),
      ...(parsed.success && again !== pin
        ? { again: "The two PINs are not the same." }
        : {}),
    };
    setProblem(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    onChosen(pin)
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <View style={{ gap: space.lg }}>
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body>
        Your PIN is how you take over this phone from a colleague, so that each
        sale carries the name of who made it. Keep it to yourself.
      </Body>
      <PinField
        label="New PIN"
        value={pin}
        onChange={setPin}
        error={problem.pin}
      />
      <PinField
        label="The same PIN again"
        value={again}
        onChange={setAgain}
        error={problem.again}
      />
      <Button label={submitLabel} busy={busy} onPress={submit} />
    </View>
  );
}

/**
 * The shut counter (UI-SPEC 4.1 items 26 and 27): choose who you are among
 * the staff on this phone, then give your PIN. It works with no network.
 */
export function Unlock() {
  const staff = useLocal(listLocalStaff);
  const last = useLocal(activeStaff);
  const [chosen, setChosen] = useState<LocalStaff | null>(null);
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [fingerprint, setFingerprint] = useState(false);
  // Whoever used the phone last is offered first; anyone else taps their name.
  const who = chosen ?? (staff?.length === 1 ? staff[0] : last) ?? null;

  useEffect(() => {
    let current = true;
    if (!who) return;
    void Promise.all([canUseBiometrics(), prefersBiometrics(who.id)]).then(
      ([able, wants]) => {
        if (current) setFingerprint(able && wants);
      },
    );
    return () => {
      current = false;
    };
  }, [who]);

  if (staff === null) return <Loading label="Opening Omari" />;

  if (!who)
    return (
      <Screen title="Who is selling?">
        <Body muted>Tap your name, then enter your PIN.</Body>
        {staff.map((member) => (
          <Row
            key={member.id}
            title={member.name}
            detail={
              member.locked
                ? "Locked. Ask a manager to reset your PIN."
                : roleWord(member.role)
            }
            onPress={() => {
              setChosen(member);
              setPin("");
              setProblem(undefined);
            }}
          />
        ))}
      </Screen>
    );

  const tryPin = (typed: string) => {
    setBusy(true);
    setProblem(undefined);
    void unlock(who.id, typed)
      .then(async (verdict) => {
        if (verdict !== "OK") {
          setPin("");
          setProblem(
            verdict === "LOCKED"
              ? `Too many wrong PINs. Ask a manager to reset your PIN, then sign in and choose a new one.`
              : "That PIN is not right. Try again.",
          );
          return;
        }
        // Offered once, to whoever has just proved their PIN.
        if ((await canUseBiometrics()) && !(await prefersBiometrics(who.id))) {
          const yes = await confirm({
            title: "Unlock with your fingerprint next time?",
            body: "Only on this phone. Your PIN still works.",
            confirm: "Yes, use it",
            cancel: "No, keep the PIN",
          });
          if (yes) await chooseBiometrics(who.id, true);
        }
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title={who.name}
      subtitle={roleWord(who.role)}
      {...(staff.length > 1
        ? {
            onBack: () => {
              setChosen(null);
              setPin("");
              setProblem(undefined);
            },
          }
        : {})}
    >
      {who.locked ? (
        <Banner
          tone="danger"
          text={`${String(PIN_MAX_TRIES)} wrong PINs were entered for you on this phone. Ask a manager to reset your PIN, then sign in and choose a new one.`}
        />
      ) : (
        <>
          <PinField
            label="Your PIN"
            value={pin}
            onChange={setPin}
            onFull={tryPin}
            error={problem}
          />
          {busy ? <Body muted>Checking.</Body> : null}
          {fingerprint ? (
            <Button
              label="Use fingerprint or face"
              tone="secondary"
              onPress={() => {
                void unlockByBiometrics(who.id);
              }}
            />
          ) : null}
          <Body muted>
            Forgot your PIN? A manager can reset it. Then sign in with your
            phone number and choose a new one.
          </Body>
        </>
      )}
      {staff.length > 1 ? (
        <Button
          label="I am someone else"
          tone="text"
          onPress={() => {
            setChosen(null);
            setPin("");
            setProblem(undefined);
          }}
        />
      ) : null}
    </Screen>
  );
}
