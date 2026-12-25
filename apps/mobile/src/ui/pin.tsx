import { PIN_MAX_TRIES, zPin } from "@omari/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { failureText } from "../lib/auth-form";
import { roleWord } from "../lib/manage";
import {
  canUseBiometrics,
  chooseBiometrics,
  manage,
  prefersBiometrics,
  sync,
  unlock,
  unlockByBiometrics,
  useLocal,
} from "../lib/runtime";
import { activeStaff, listLocalStaff, type LocalStaff } from "../lib/staff";
import { confirm } from "./confirm";
import { useBusiness, useStepUp } from "./manage";
import { BrandMark } from "./brand";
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
  const [renewing, setRenewing] = useState(false);
  const business = useBusiness();
  const stepUp = useStepUp();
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

  // The phone is signed in as one person. Nobody stands above an owner to
  // reset their PIN, so that person proves themselves by a texted code and
  // chooses a new one here. Everyone else is reset by whoever manages them.
  const own = who !== null && who.id === business?.membershipId;
  const forgot = own
    ? null
    : who?.role === "OWNER"
      ? "Sign in with your own phone number on your phone to choose a new one."
      : "Ask a manager or the owner to reset it, then sign in and choose a new one.";

  if (own && renewing)
    return (
      <Screen
        title="Choose a new PIN"
        onBack={() => {
          setRenewing(false);
        }}
      >
        {stepUp.prompt ?? (
          <>
            <Body muted>
              This needs the internet. We text a code to your own number to
              confirm it is you.
            </Body>
            <ChoosePin
              submitLabel="Save new PIN"
              onChosen={async (chosenPin) => {
                await stepUp.run(async () => {
                  await manage.setPin(business.businessId, chosenPin);
                  // The phone checks PINs from its own copy, which a sync refreshes.
                  await sync();
                  await unlock(who.id, chosenPin);
                });
              }}
            />
          </>
        )}
      </Screen>
    );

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
                ? "Locked: too many wrong PINs."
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
              ? `Too many wrong PINs. ${forgot ?? "Choose a new PIN to carry on."}`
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
      right={<BrandMark size={32} onDark />}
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
          text={`${String(PIN_MAX_TRIES)} wrong PINs were entered for you on this phone. ${forgot ?? "Choose a new PIN to carry on."}`}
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
          {forgot ? <Body muted>{`Forgot your PIN? ${forgot}`}</Body> : null}
        </>
      )}
      {own ? (
        <Button
          label={who.locked ? "Choose a new PIN" : "Forgot your PIN?"}
          tone={who.locked ? "primary" : "text"}
          onPress={() => {
            setRenewing(true);
          }}
        />
      ) : null}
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
