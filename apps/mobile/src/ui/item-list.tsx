import { useEffect, useState } from "react";

import {
  Banner,
  Button,
  Empty,
  Field,
  Group,
  Loading,
  Row,
  Screen,
} from "./kit";
import { useRemote } from "./manage";

export interface Item {
  detail: string;
  end: string;
  /** How many are chosen already; nothing is shown for none. */
  held?: string | undefined;
  id: string;
  picture: null | string;
  title: string;
}

/**
 * Items to put on a delivery or an invoice: one press each, as many as are
 * needed, and back when done. A whole barcode typed finds one thing.
 */
export function ItemList<T>({
  empty,
  onDone,
  onPick,
  read,
  show,
  title,
}: {
  empty: string;
  onDone: () => void;
  onPick: (item: T) => void;
  read: (search: string) => Promise<{ items: T[] }>;
  show: (item: T) => Item;
  title: string;
}) {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  // Asked for once the typing rests, not a request a letter.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [typed]);
  const { data, problem } = useRemote(() => read(search), search);
  return (
    <Screen
      title={title}
      onBack={onDone}
      footer={<Button label="Done" onPress={onDone} />}
    >
      <Field
        hideLabel
        label="Name or barcode"
        placeholder="Name or barcode"
        value={typed}
        onChangeText={setTyped}
        autoCorrect={false}
        maxLength={120}
      />
      {problem ? <Banner tone="danger" text={problem} /> : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your items" />
        )
      ) : data.items.length === 0 ? (
        <Empty text={search ? "Nothing matches." : empty} />
      ) : (
        <Group>
          {data.items.map((item) => {
            const { detail, end, held, id, picture, title: name } = show(item);
            return (
              <Row
                key={id}
                dot
                picture={picture}
                title={name}
                detail={detail}
                end={held ? `${held} added` : end}
                onPress={() => {
                  onPick(item);
                }}
              />
            );
          })}
        </Group>
      )}
    </Screen>
  );
}
