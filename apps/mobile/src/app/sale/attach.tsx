import { Money, newId } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { attachGap, sendAttachment } from "../../lib/attach";
import {
  browseLocal,
  type LocalItem,
  searchLocal,
} from "../../lib/catalogue-local";
import {
  addItem,
  changeLine,
  draftTotals,
  emptyDraft,
  type SaleDraft,
  typedMoney,
} from "../../lib/counter";
import { formatDate } from "../../lib/format";
import { saleForReturn } from "../../lib/returns";
import { api, local, localChanged, sync } from "../../lib/runtime";
import {
  Banner,
  Body,
  Button,
  Empty,
  Field,
  Loading,
  MoneyLine,
  ProductRow,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const cedis = (amount: bigint) => Money.format(Money.of(amount));

/**
 * UI-SPEC 4.3 item 109: say what a quick sale was for. A basket that must
 * come to the sale's amount exactly; the sale's money does not change, and
 * the goods leave stock on the day of the sale.
 */
export default function AttachProducts() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const {
    data: sale,
    problem,
    reload,
  } = useRemote(() => saleForReturn(api, id), id);
  // One id for this screen: a second press attaches once.
  const [attachmentId] = useState(newId);
  // Only on this screen: it is not the counter's basket.
  const [draft, setDraft] = useState<SaleDraft>(emptyDraft);
  const [off, setOff] = useState("");
  const [text, setText] = useState("");
  const [found, setFound] = useState<LocalItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    let current = true;
    void local((db) =>
      text.trim() ? searchLocal(db, text) : browseLocal(db),
    ).then((rows) => {
      if (current) setFound(rows);
    });
    return () => {
      current = false;
    };
  }, [text]);

  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Attach products" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (sale === null || found === null)
    return <Loading label="Opening the sale" />;
  if (!sale.needsDetails)
    return (
      <Screen title="Attach products" onBack={back}>
        <Empty text="This sale already has its products, or cannot take any." />
      </Screen>
    );

  const totals = draftTotals(draft);
  const gap = attachGap(draft, sale.total);
  const discount = off.trim() === "" ? Money.of(0n) : typedMoney(off);
  const attach = () => {
    setBusy(true);
    setFailure(undefined);
    local((db) => sendAttachment(db, api, sale.id, attachmentId, draft))
      .then(
        () => {
          toast("Products attached.");
          localChanged();
          void sync();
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
      title="Attach products"
      subtitle={`Sale ${sale.number}, ${cedis(BigInt(sale.total))}`}
      onBack={back}
      footer={
        <Button
          label="Attach these products"
          busy={busy}
          disabledReason={
            draft.lines.length === 0
              ? "Tap what was sold."
              : gap > 0n
                ? `${cedis(gap)} short of the sale. Add more.`
                : gap < 0n
                  ? `${cedis(-gap)} over the sale. Take some off, or add a discount.`
                  : undefined
          }
          onPress={attach}
        />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body muted>
        {`The sale's money stays as it is. The goods leave stock on the day of the sale, ${formatDate(new Date(sale.occurredAt))}.`}
      </Body>
      <MoneyLine label="The sale" amount={cedis(BigInt(sale.total))} />
      <MoneyLine label="These products" amount={cedis(totals.total)} total />
      <Field
        placeholder="5.00"
        label="Discount that was given (GHS)"
        value={off}
        onChangeText={(typed) => {
          setOff(typed);
          const amount = typed.trim() === "" ? 0n : typedMoney(typed);
          if (amount !== null)
            setDraft((held) => ({ ...held, discount: amount.toString() }));
        }}
        error={
          discount === null ? "Enter an amount, such as 2 or 0.50." : undefined
        }
        help="Only if the customer paid less than the items' prices."
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <SectionTitle>What was sold</SectionTitle>
      <Field
        label="Find an item"
        value={text}
        onChangeText={setText}
        placeholder="Name"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={60}
      />
      {found.length === 0 ? (
        <Empty text="Nothing matches. Try fewer letters." />
      ) : (
        found.map((item) => {
          const line = draft.lines.find((held) => held.unitId === item.unitId);
          return (
            <ProductRow
              key={item.unitId}
              name={item.name}
              price={`${Money.format(Money.fromWire(item.price))} a ${item.unit}`}
              stock=""
              count={line ? Number(line.count) / 1000 : 0}
              onAdd={() => {
                setDraft((held) => addItem(held, item));
              }}
              onRemove={() => {
                if (line)
                  setDraft((held) =>
                    changeLine(held, line.id, {
                      count: (BigInt(line.count) - 1000n).toString(),
                    }),
                  );
              }}
            />
          );
        })
      )}
    </Screen>
  );
}
