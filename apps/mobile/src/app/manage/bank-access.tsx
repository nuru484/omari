import {
  BANK_ACCESS_DAYS,
  BANK_HISTORY_MONTHS,
  BANK_SCOPES,
  type BankAuthorisationView,
  type BankAuthoriseInput,
  type BankScope,
  bankScopeWords,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate } from "../../lib/format";
import { manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Loading,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import {
  LoadProblem,
  useBusiness,
  useRemote,
  useStepUp,
} from "../../ui/manage";

const months = (n: number) => (n === 12 ? "year" : `${String(n)} months`);
const SCOPES = BANK_SCOPES.map((value) => ({
  label: bankScopeWords(value).title,
  value,
}));
const HISTORY = BANK_HISTORY_MONTHS.map((value) => ({
  label: `The last ${months(value)}`,
  value: String(value),
}));
const DAYS_WORDS: Record<BankAuthoriseInput["days"], string> = {
  180: "6 months",
  30: "1 month",
  365: "1 year",
  90: "3 months",
};
const DAYS = BANK_ACCESS_DAYS.map((value) => ({
  label: DAYS_WORDS[value],
  value: String(value),
}));

const terms = (row: BankAuthorisationView) =>
  `${bankScopeWords(row.scope).title}, the last ${months(row.historyMonths)}. Until ${formatDate(new Date(row.expiresAt))}.`;

/**
 * UI-SPEC 4.11 item 263: the owner lets a named bank see the business's
 * record: which bank, what it sees and never sees, how far back and for
 * how long, after a fresh code. Ending it is one press and needs no code.
 */
export default function BankAccess() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const {
    data: access,
    problem,
    reload,
  } = useRemote(() => manage.bankAccess(id), id);
  const stepUp = useStepUp();
  const [asking, setAsking] = useState(false);
  const [bankId, setBankId] = useState<null | string>(null);
  const [scope, setScope] = useState<BankScope>("SALES");
  const [history, setHistory] = useState("12");
  const [days, setDays] = useState("90");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Bank access" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (access === null) return <Loading label="Opening bank access" />;
  const standing = access.authorisations.filter(
    (row) => row.state === "ACTIVE",
  );
  const words = bankScopeWords(scope);

  const authorise = () => {
    if (!bankId) {
      setFailure("Choose the bank.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    stepUp
      .run(async () => {
        await manage.authoriseBank(id, {
          bankId,
          days: Number(days) as BankAuthoriseInput["days"],
          historyMonths: Number(history) as BankAuthoriseInput["historyMonths"],
          scope,
        });
        setAsking(false);
        await reload();
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const end = async (row: BankAuthorisationView) => {
    const sure = await confirm({
      title: `End ${row.bank.name}'s access?`,
      body: "It can no longer see your records, from now. What it has already read stays on record.",
      confirm: "End access",
      cancel: "Keep it",
    });
    if (!sure) return;
    setFailure(undefined);
    manage.endBankAccess(id, row.id).then(reload, (error: unknown) => {
      setFailure(failureText(error));
    });
  };

  return (
    <Screen
      title="Bank access"
      onBack={back}
      onRefresh={reload}
      {...(asking && !stepUp.prompt && access.banks.length > 0
        ? {
            footer: (
              <Button
                label="Authorise this bank"
                busy={busy}
                onPress={authorise}
              />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body>
        When you ask a bank for a loan, you can let it see your sales record on
        Omari. You choose the bank, what it sees and for how long, and you can
        end it at any time.
      </Body>
      <SectionTitle>Banks that can see now</SectionTitle>
      {standing.length === 0 ? (
        <Body>No bank can see your records.</Body>
      ) : (
        standing.map((row) => (
          <Body key={row.id}>{`${row.bank.name}. ${terms(row)}`}</Body>
        ))
      )}
      {standing.map((row) => (
        <Button
          key={row.id}
          label={`End ${row.bank.name}'s access`}
          tone="text"
          onPress={() => {
            void end(row);
          }}
        />
      ))}

      {stepUp.prompt ??
        (asking ? (
          access.banks.length === 0 ? (
            <Body>
              Omari does not work with any bank yet. When it does, you can
              choose one here.
            </Body>
          ) : (
            <>
              <SectionTitle>Authorise a bank</SectionTitle>
              <Choice
                label="Bank"
                options={access.banks.map((bank) => ({
                  label: bank.name,
                  value: bank.id,
                }))}
                value={bankId}
                onChange={setBankId}
              />
              <Choice
                label="What it may see"
                options={SCOPES}
                value={scope}
                onChange={setScope}
              />
              <Body>{words.sees}</Body>
              <Body muted>{words.never}</Body>
              <Choice
                label="How far back"
                options={HISTORY}
                value={history}
                onChange={setHistory}
              />
              <Choice
                label="For how long"
                options={DAYS}
                value={days}
                onChange={setDays}
              />
              <Button
                label="Not now"
                tone="text"
                onPress={() => {
                  setAsking(false);
                }}
              />
            </>
          )
        ) : (
          <>
            <Button
              label="Authorise a bank"
              tone="secondary"
              onPress={() => {
                setAsking(true);
              }}
            />
            <Body muted>
              Authorising takes a code to your own number. The Omari website
              shows each time a bank reads your records, and is where you put up
              documents of your own for it.
            </Body>
          </>
        ))}
    </Screen>
  );
}
