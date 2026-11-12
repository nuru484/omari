import { newId } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { stock, useDevice, useLocal } from "../../lib/runtime";
import { localCategories } from "../../lib/stocktake";
import { Agree, Choice } from "../../ui/apply";
import {
  Banner,
  Body,
  Button,
  Field,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { useBusiness } from "../../ui/manage";

/**
 * UI-SPEC 4.6 item 178: start a count of this phone's branch, the whole of
 * it or only some categories. Selling can go on while it is counted.
 */
export default function NewStocktake() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const categories = useLocal(localCategories) ?? [];
  // One id for this form: started twice, it is one count.
  const [stocktakeId] = useState(newId);
  const [covers, setCovers] = useState<"some" | "whole">("whole");
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const start = () => {
    if (covers === "some" && chosen.length === 0) {
      setFailure("Choose at least one category to count.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    stock
      .startStocktake(id, {
        branchId: device?.branchId ?? "",
        categoryIds: covers === "some" ? chosen : [],
        id: stocktakeId,
        note: note.trim() || null,
      })
      .then(
        (take) => {
          router.replace(`/manage/stocktake-count?id=${take.id}`);
        },
        (error: unknown) => {
          setFailure(
            failureCode(error) === "CONFLICT"
              ? "A count is already open at this branch. Finish or cancel it first."
              : failureText(error),
          );
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Start a count"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Start counting" busy={busy} onPress={start} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body muted>
        Count what is really on the shelf. You will not be shown what the book
        says, and selling can go on while you count.
      </Body>
      <Choice
        label="What to count"
        value={covers}
        onChange={setCovers}
        options={[
          { label: "The whole branch", value: "whole" },
          { label: "Only some categories", value: "some" },
        ]}
      />
      {covers === "some" ? (
        categories.length === 0 ? (
          <Banner
            tone="info"
            text="Your products have no categories yet. Count the whole branch, or add categories in Products."
          />
        ) : (
          <>
            <SectionTitle>Categories to count</SectionTitle>
            {categories.map((category) => (
              <Agree
                key={category.id}
                label={category.name}
                checked={chosen.includes(category.id)}
                onChange={(on) => {
                  setChosen((now) =>
                    on
                      ? [...now, category.id]
                      : now.filter((one) => one !== category.id),
                  );
                }}
              />
            ))}
          </>
        )
      ) : null}
      <Field
        placeholder="Counting the back shelves first"
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={300}
      />
    </Screen>
  );
}
