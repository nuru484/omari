import { router } from "expo-router";
import { useState } from "react";

import { failureText, phoneError } from "../../lib/auth-form";
import type { StaffInput } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { PhoneField } from "../../ui/auth";
import { Banner, Body, Button, Screen } from "../../ui/kit";
import {
  StaffFields,
  staffProblem,
  useBusiness,
  useRemote,
} from "../../ui/manage";
import { toast } from "../../ui/toast";

/** UI-SPEC 4.1 item 29: offer someone a role by their phone number. */
export default function Invite() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const branches = useRemote(() => manage.branches(id), id);
  const [phone, setPhone] = useState("");
  const [person, setPerson] = useState<StaffInput>({
    allBranches: true,
    branchIds: [],
    name: "",
    role: "CASHIER",
  });
  const [phoneProblem, setPhoneProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const send = () => {
    const invalid = phoneError(phone);
    setPhoneProblem(invalid);
    const problem = staffProblem(person);
    setFailure(problem);
    if (invalid || problem) return;
    setBusy(true);
    manage
      .invite(id, { ...person, name: person.name.trim(), phone })
      .then(
        () => {
          toast(`${person.name.trim()} has been sent an invitation.`);
          router.back();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Invite someone"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Send invitation" busy={busy} onPress={send} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body>
        We text them an invitation. They get the Omari app, sign up with this
        number, and accept.
      </Body>
      <PhoneField
        value={phone}
        onChange={setPhone}
        error={phoneProblem}
        help="Their own number. They sign in with it."
      />
      <StaffFields
        branches={branches.data ?? []}
        value={person}
        onChange={setPerson}
        {...(business?.role === "MANAGER"
          ? { roles: ["CASHIER", "STOCK_KEEPER"] as const }
          : {})}
      />
    </Screen>
  );
}
