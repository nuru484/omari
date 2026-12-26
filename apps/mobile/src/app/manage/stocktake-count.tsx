import { useKeepAwake } from "expo-keep-awake";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import { failureCode } from "../../lib/auth-form";
import {
  findBarcode,
  type LocalItem,
  searchLocal,
  unitsOf,
} from "../../lib/catalogue-local";
import {
  local,
  localChanged,
  stock,
  useDevice,
  useLocal,
} from "../../lib/runtime";
import {
  countable,
  countedItems,
  countKey,
  countLine,
  type CountSheet,
  itemsCovered,
  openSheet,
  putCount,
  readSheet,
  sendCounts,
  typedCount,
  unsentCounts,
  writeSheet,
} from "../../lib/stocktake";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Row,
  Screen,
  SectionTitle,
  Group,
} from "../../ui/kit";
import { LoadProblem, useBusiness } from "../../ui/manage";
import { Scanner } from "../../ui/scanner";
import { toast } from "../../ui/toast";

type Batch = CountSheet["batches"][string][number];
/** What is being counted: an item, and its batch once chosen where it has any. */
interface Counting {
  batch: Batch | null | undefined;
  item: LocalItem;
  units: LocalItem[];
}

/**
 * UI-SPEC 4.6 item 179: count the shelf. Find an item by scanning or by
 * name and say how many there are, in each way it is packed. The book's
 * figure is never shown. Every count is kept on the phone at once and sent
 * when there is a network, so counting works with none. The screen stays
 * awake.
 */
export default function Count() {
  useKeepAwake();
  const { id: stocktakeId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const kept = useLocal(readSheet);
  const sheet = kept?.stocktakeId === stocktakeId ? kept : null;
  const covered = useLocal((db) => itemsCovered(db, sheet?.categoryIds ?? []));
  const [problem, setProblem] = useState<string>();
  const [over, setOver] = useState(false);
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<LocalItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [counting, setCounting] = useState<Counting | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [fieldProblem, setFieldProblem] = useState<string>();

  /** Sends what the server lacks. With no network it waits: nothing is lost. */
  const send = useCallback(() => {
    void local((db) =>
      sendCounts(db, (takeId, counts) =>
        stock.countStocktake(id, takeId, counts),
      ),
    ).then(localChanged, (error: unknown) => {
      // The count was sent for review, posted or cancelled meanwhile.
      if (["CONFLICT", "FORBIDDEN"].includes(failureCode(error) ?? ""))
        setOver(true);
    });
  }, [id]);

  // Opening the count asks the server what it covers and which batches the
  // branch holds, once. After that the phone needs no network to count.
  const open = useCallback(() => {
    void Promise.all([
      stock.stocktake(id, stocktakeId),
      stock.batches(id, { branchId }),
    ]).then(
      async ([take, held]) => {
        if (take.status === "POSTED" || take.status === "CANCELLED")
          setOver(true);
        await local(async (db) => {
          // ponytail: the branch's first 200 batches; an item whose batches
          // fall outside them is counted as one. Page the list if a branch
          // ever holds more.
          await writeSheet(
            db,
            openSheet(await readSheet(db), take, held.batches),
          );
        });
        localChanged();
        send();
      },
      () => {
        // No network: carry on with the sheet the phone already has.
        void local(readSheet).then((have) => {
          if (have?.stocktakeId !== stocktakeId)
            setProblem(
              "Opening a count needs the network once. After that you can count with none.",
            );
        });
      },
    );
  }, [branchId, id, send, stocktakeId]);
  useEffect(open, [open]);

  useEffect(() => {
    let current = true;
    void local((db) => searchLocal(db, typed)).then((items) => {
      if (current) setFound(items);
    });
    return () => {
      current = false;
    };
  }, [typed]);

  if (problem)
    return (
      <Screen
        title="Count"
        onBack={() => {
          router.back();
        }}
      >
        <LoadProblem
          text={problem}
          onRetry={() => {
            setProblem(undefined);
            open();
          }}
        />
      </Screen>
    );
  if (!sheet) return <Loading label="Opening the count" />;

  const pick = async (item: LocalItem) => {
    const belongs = await local((db) =>
      countable(db, item.productId, sheet.categoryIds),
    );
    if (belongs !== "yes") {
      toast(
        belongs === "no"
          ? `${item.name} is not kept in stock, so it is not counted.`
          : `${item.name} is not in the categories this count covers.`,
        "error",
      );
      return;
    }
    const units = await local((db) => unitsOf(db, item.variantId));
    setFields({});
    setFieldProblem(undefined);
    setScanning(false);
    setCounting({
      // An item whose batches the branch holds is counted batch by batch.
      batch: sheet.batches[item.variantId]?.length ? undefined : null,
      item,
      units,
    });
  };

  if (counting && counting.batch === undefined)
    return (
      <Screen
        title="Which batch?"
        subtitle={counting.item.name}
        onBack={() => {
          setCounting(null);
        }}
      >
        <Body muted>
          This item is kept in batches. Count each batch on its own.
        </Body>
        <Group>
          {(sheet.batches[counting.item.variantId] ?? []).map((batch) => {
            const held =
              sheet.counts[countKey(counting.item.variantId, batch.id)];
            return (
              <Row
                key={batch.id}
                title={`Batch ${batch.number}`}
                detail={held ? `Counted ${countLine(held)}` : "Not counted yet"}
                onPress={() => {
                  setCounting({ ...counting, batch });
                }}
              />
            );
          })}
        </Group>
        <Row
          title="Stock with no batch"
          detail={
            sheet.counts[countKey(counting.item.variantId, null)]
              ? `Counted ${countLine(sheet.counts[countKey(counting.item.variantId, null)] as never)}`
              : "Goods with no batch number on them"
          }
          onPress={() => {
            setCounting({ ...counting, batch: null });
          }}
        />
      </Screen>
    );

  if (counting) {
    const { item, units } = counting;
    const batch = counting.batch ?? null;
    const held = sheet.counts[countKey(item.variantId, batch?.id ?? null)];
    const save = (how: "add" | "replace") => {
      const counted = typedCount(
        units.map((unit) => ({
          factor: unit.factor,
          text: fields[unit.unitId] ?? "",
        })),
      );
      if (counted === null) {
        setFieldProblem("Enter how many there are, such as 3 or 0.");
        return;
      }
      void local(async (db) => {
        // Read again: another count may have been sent meanwhile.
        const now = await readSheet(db);
        if (now?.stocktakeId !== stocktakeId) return null;
        const next = putCount(
          now,
          {
            baseUnit: item.baseUnit,
            batch: batch && { id: batch.id, number: batch.number },
            name: item.name,
            variantId: item.variantId,
          },
          counted,
          how,
          new Date(),
        );
        await writeSheet(db, next);
        return next.counts[countKey(item.variantId, batch?.id ?? null)];
      }).then((saved) => {
        if (!saved) return;
        localChanged();
        toast(`${item.name}: ${countLine(saved)}.`);
        setCounting(null);
        setTyped("");
        send();
      });
    };
    return (
      <Screen
        title="How many?"
        subtitle={batch ? `${item.name}, batch ${batch.number}` : item.name}
        onBack={() => {
          setCounting(
            sheet.batches[item.variantId]?.length
              ? { ...counting, batch: undefined }
              : null,
          );
        }}
        footer={
          held ? (
            <>
              <Button
                label="Add to what was counted"
                onPress={() => {
                  save("add");
                }}
              />
              <Button
                label="Replace what was counted"
                tone="secondary"
                onPress={() => {
                  save("replace");
                }}
              />
            </>
          ) : (
            <Button
              label="Save the count"
              onPress={() => {
                save("replace");
              }}
            />
          )
        }
      >
        {held ? (
          <Banner
            tone="info"
            text={`Counted so far: ${countLine(held)}. Add to it if there is more somewhere else, or replace it.`}
          />
        ) : null}
        {units.map((unit, index) => (
          <Field
            placeholder="12"
            key={unit.unitId}
            label={`How many ${unit.unit}`}
            value={fields[unit.unitId] ?? ""}
            onChangeText={(text) => {
              setFields((now) => ({ ...now, [unit.unitId]: text }));
              setFieldProblem(undefined);
            }}
            error={index === 0 ? fieldProblem : undefined}
            keyboardType="decimal-pad"
            maxLength={12}
            autoFocus={index === 0}
          />
        ))}
        <Body muted>
          {units.length > 1
            ? "Fill in each way it is packed; they are added up. Enter 0 if there is none."
            : "Enter 0 if there is none."}
        </Body>
      </Screen>
    );
  }

  const counts = Object.values(sheet.counts).sort((a, b) =>
    b.countedAt.localeCompare(a.countedAt),
  );
  const waiting = unsentCounts(sheet).length;
  return (
    <Screen
      title="Count"
      subtitle={sheet.number}
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Done for now"
          onPress={() => {
            router.replace(`/manage/stocktake?id=${stocktakeId}`);
          }}
        />
      }
    >
      {over ? <Banner tone="warning" text="This count is closed." /> : null}
      <Body>
        {`${String(countedItems(sheet))} of ${String(covered ?? 0)} ${covered === 1 ? "item" : "items"} counted.`}
      </Body>
      {waiting > 0 ? (
        <Banner
          tone="offline"
          text={`${String(waiting)} ${waiting === 1 ? "count is" : "counts are"} kept on this phone and will be sent when there is a network.`}
          actionLabel="Send now"
          onAction={send}
        />
      ) : null}
      {scanning ? (
        <>
          <Scanner
            onCode={(barcode) => {
              void local((db) => findBarcode(db, barcode)).then((item) => {
                if (item) void pick(item);
                else toast(`No item has the barcode ${barcode}.`, "error");
              });
            }}
          />
          <Button
            label="Find by name instead"
            tone="secondary"
            onPress={() => {
              setScanning(false);
            }}
          />
        </>
      ) : (
        <>
          <Button
            label="Scan a barcode"
            tone="secondary"
            onPress={() => {
              setScanning(true);
            }}
          />
          <Field
            placeholder="Name or barcode"
            label="Or find by name"
            value={typed}
            onChangeText={setTyped}
            autoCorrect={false}
            maxLength={120}
          />
          <Group>
            {found.map((item) => {
              const done = counts.filter(
                (one) => one.variantId === item.variantId,
              );
              return (
                <Row
                  key={item.unitId}
                  title={item.name}
                  detail={
                    done.length > 0
                      ? `Counted ${done.map(countLine).join("; ")}`
                      : "Not counted yet"
                  }
                  onPress={() => {
                    void pick(item);
                  }}
                />
              );
            })}
          </Group>
          {typed.trim() !== "" && found.length === 0 ? (
            <Body muted>No item matches.</Body>
          ) : null}
        </>
      )}
      {counts.length > 0 && typed.trim() === "" && !scanning ? (
        <>
          <SectionTitle>Counted on this phone</SectionTitle>
          {counts.slice(0, 30).map((one) => (
            <Body key={countKey(one.variantId, one.batch?.id ?? null)}>
              {`${one.name}: ${countLine(one)}`}
            </Body>
          ))}
          {counts.length > 30 ? (
            <Body muted>{`And ${String(counts.length - 30)} more.`}</Body>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
