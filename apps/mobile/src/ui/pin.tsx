import { zPin } from "@omari/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { failureText } from "../lib/auth-form";
import {
  canUseBiometrics,
  chooseBiometrics,
  manage,
  prefersBiometrics,
  session,
  sync,
  unlock,
  unlockByBiometrics,
  useLocal,
} from "../lib/runtime";
import { activeStaff, isLockedOut } from "../lib/staff";
import { FormLink } from "./auth";
import { confirm } from "./confirm";
import { Banner, Button, DigitBoxes, Screen } from "./kit";
import { useBusiness, useStepUp } from "./manage";
import { Lock } from "./icons";
import { Text } from "./text";
import { color, font, space } from "./theme";

/** A padlock and a line under the title: what this screen wants. */
function LockLine({ text }: { text: string }) {
  return (
    <View style={s.line}>
      <Lock size={18} color={color.muted} />
      <Text style={s.lineText}>{text}</Text>
    </View>
  );
}

/** Chooses a PIN: six digits, then the same again. */
export function ChoosePin({
  onBack,
  onChosen,
}: {
  onBack?: () => void;
  /** Saves it. A refusal is shown and the choosing starts over. */
  onChosen: (pin: string) => Promise<void>;
}) {
  const [first, setFirst] = useState<null | string>(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const again = (text: string) => {
    setProblem(text);
    setFirst(null);
    setTyped("");
  };
  const full = (pin: string) => {
    setProblem(undefined);
    if (first === null) {
      if (!zPin.safeParse(pin).success) {
        again("Too easy to guess. Choose another.");
        return;
      }
      setFirst(pin);
      setTyped("");
      return;
    }
    if (pin !== first) {
      again("The two were not the same. Start again.");
      return;
    }
    setBusy(true);
    onChosen(pin)
      .catch((error: unknown) => {
        again(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Screen centred title="Choose a PIN" {...(onBack ? { onBack } : {})}>
      <LockLine
        text={
          first === null ? "It locks Omari on this phone" : "Enter it again"
        }
      />
      <DigitBoxes
        key={first === null ? "first" : "again"}
        label={first === null ? "New PIN" : "The same PIN again"}
        value={typed}
        onChange={setTyped}
        onFull={full}
        error={problem}
        busy={busy}
        hidden
      />
    </Screen>
  );
}

/**
 * The locked phone (UI-SPEC 4.1 item 26). It is one person's: they open it
 * with their PIN or fingerprint, choose a new PIN with a texted code, or
 * sign out so that a colleague can sign in.
 */
export function Unlock() {
  const name = useLocal(activeStaff)?.name;
  const out = useLocal(isLockedOut) ?? false;
  const business = useBusiness();
  const stepUp = useStepUp();
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [fingerprint, setFingerprint] = useState(false);
  const [renewing, setRenewing] = useState(false);

  useEffect(() => {
    void prefersBiometrics().then((wants) => {
      setFingerprint(wants);
      if (wants) void unlockByBiometrics();
    });
  }, []);

  if (renewing && business)
    return stepUp.prompt ? (
      <Screen
        centred
        title="Choose a PIN"
        onBack={() => {
          setRenewing(false);
        }}
      >
        {stepUp.prompt}
      </Screen>
    ) : (
      <ChoosePin
        onBack={() => {
          setRenewing(false);
        }}
        onChosen={async (chosen) => {
          await stepUp.run(async () => {
            await manage.setPin(business.businessId, chosen);
            // The phone checks the PIN from its own copy, which a sync brings.
            await sync();
            await unlock(chosen);
          });
        }}
      />
    );

  const full = (typed: string) => {
    setBusy(true);
    setProblem(undefined);
    void unlock(typed)
      .then(async (verdict) => {
        if (verdict !== "OK") {
          setPin("");
          setProblem(verdict === "WRONG" ? "Wrong PIN. Try again." : undefined);
          return;
        }
        // Offered once, to whoever has just proved their PIN.
        if ((await canUseBiometrics()) && !(await prefersBiometrics())) {
          const yes = await confirm({
            title: "Unlock with your fingerprint next time?",
            body: "Your PIN still works.",
            confirm: "Yes, use it",
            cancel: "No, keep the PIN",
          });
          await chooseBiometrics(yes);
        }
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const signOut = async () => {
    const sure = await confirm({
      title: "Sign out of Omari?",
      body: "You will need your phone number and password to sign in again.",
      confirm: "Sign out",
      cancel: "Stay signed in",
    });
    if (sure) await session.signOut();
  };

  return (
    <Screen centred title={name ?? "Welcome back"}>
      <LockLine
        text={out ? "Omari is locked" : "Enter your PIN to unlock Omari"}
      />
      {out ? (
        <Banner tone="danger" text="Too many wrong PINs. Choose a new one." />
      ) : (
        <DigitBoxes
          label="Your PIN"
          value={pin}
          onChange={(digits) => {
            setPin(digits);
            if (digits) setProblem(undefined);
          }}
          onFull={full}
          error={problem}
          busy={busy}
          hidden
        />
      )}
      {fingerprint && !out ? (
        <Button
          label="Use fingerprint or face"
          tone="secondary"
          onPress={() => {
            void unlockByBiometrics();
          }}
        />
      ) : null}
      {out ? (
        <Button
          label="Choose a new PIN"
          onPress={() => {
            setRenewing(true);
          }}
        />
      ) : (
        <FormLink
          label="Forgot your PIN?"
          onPress={() => {
            setRenewing(true);
          }}
        />
      )}
      <FormLink
        lead="Not you?"
        label="Sign out"
        onPress={() => {
          void signOut();
        }}
      />
    </Screen>
  );
}

/** Changing it from More, once a texted code says who is asking. */
export function ChangePin() {
  const business = useBusiness();
  const stepUp = useStepUp();
  const back = () => {
    router.back();
  };
  if (stepUp.prompt)
    return (
      <Screen centred title="Choose a PIN" onBack={back}>
        {stepUp.prompt}
      </Screen>
    );
  return (
    <ChoosePin
      onBack={back}
      onChosen={async (pin) => {
        if (!business) return;
        await stepUp.run(async () => {
          await manage.setPin(business.businessId, pin);
          await sync();
          back();
        });
      }}
    />
  );
}

const s = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    marginTop: -space.sm,
  },
  lineText: { fontSize: font.body, color: color.muted },
});
