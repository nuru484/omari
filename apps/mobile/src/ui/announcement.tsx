import {
  ANNOUNCEMENT_WORDS,
  announcementKind,
  type NotificationView,
} from "@omari/core";
import { useState } from "react";

import { since } from "../lib/notices";
import { Body, Button } from "./kit";
import { Sheet } from "./sheet";

/** What Omari announced, whole, over whatever page is open. */
export function AnnouncementSheet({
  one,
  onClose,
}: {
  one: NotificationView | undefined;
  onClose: (id: string) => void;
}) {
  // Its words stay while the sheet goes down.
  const [last, setLast] = useState(one);
  if (one && one.id !== last?.id) setLast(one);
  const close = () => {
    if (one) onClose(one.id);
  };
  return (
    <Sheet
      open={one !== undefined}
      onClose={close}
      title={last?.title ?? ""}
      footer={<Button label="Got it" onPress={close} />}
    >
      {last ? (
        <>
          <Body muted>
            {`${ANNOUNCEMENT_WORDS[announcementKind(last.kind) ?? "INFO"]} from Omari, ${since(last.createdAt, new Date())}`}
          </Body>
          <Body>{last.body}</Body>
        </>
      ) : null}
    </Sheet>
  );
}
