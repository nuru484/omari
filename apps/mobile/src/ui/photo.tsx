import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";

import { failureText } from "../lib/auth-form";
import {
  CameraRefused,
  type SquarePhoto,
  takeSquarePhoto,
} from "../lib/capture";
import { confirm } from "./confirm";
import { Camera, Image as ImageIcon, Trash2 } from "./icons";
import { Banner, Button, Group, Row } from "./kit";
import { Sheet } from "./sheet";
import { color, radius, space } from "./theme";
import { toast } from "./toast";

/**
 * The one way a photo is set: take it or choose it, frame it, see it, and
 * send it. The drawer stays until it has gone, so a weak signal never loses
 * the picture.
 */
export function PhotoSheet({
  has,
  onClose,
  onRemove,
  onSend,
  open,
  removeAsk,
  round = false,
  title,
}: {
  /** Whether there is one to take away. */
  has: boolean;
  onClose: () => void;
  onRemove: () => Promise<unknown>;
  onSend: (photo: Blob) => Promise<unknown>;
  open: boolean;
  /** What taking it away will mean. */
  removeAsk: string;
  round?: boolean;
  title: string;
}) {
  const [photo, setPhoto] = useState<null | SquarePhoto>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (busy) return;
    setPhoto(null);
    setFailure(undefined);
    onClose();
  };
  const pick = (source: "camera" | "gallery") => {
    setFailure(undefined);
    takeSquarePhoto(source)
      .then((taken) => {
        if (taken) setPhoto(taken);
      })
      .catch((error: unknown) => {
        setFailure(
          error instanceof CameraRefused
            ? "Omari cannot use the camera. Allow it in your phone's settings, or choose from the gallery."
            : "That photo could not be opened. Try another one.",
        );
      });
  };
  const run = (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(() => {
        toast(done);
        setPhoto(null);
        onClose();
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const remove = async () => {
    const sure = await confirm({
      title: "Remove this photo?",
      body: removeAsk,
      confirm: "Remove it",
      cancel: "Keep it",
      tone: "danger",
    });
    if (sure) run(onRemove, "Photo removed.");
  };
  return (
    <Sheet open={open} onClose={close} title={title}>
      <View style={s.body}>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        {photo ? (
          <>
            <Image
              source={{ uri: photo.uri }}
              style={[s.preview, round && s.round]}
              accessibilityLabel="The photo you chose"
              accessibilityIgnoresInvertColors
            />
            <Button
              label={busy ? "Sending" : "Save this photo"}
              busy={busy}
              onPress={() => {
                run(() => onSend(photo.blob), "Photo saved.");
              }}
            />
            {busy ? null : (
              <Button
                label="Choose another"
                tone="secondary"
                onPress={() => {
                  setPhoto(null);
                }}
              />
            )}
          </>
        ) : (
          <Group>
            <Row
              icon={Camera}
              title="Take a photo"
              onPress={() => {
                pick("camera");
              }}
            />
            <Row
              icon={ImageIcon}
              title="Choose from the gallery"
              onPress={() => {
                pick("gallery");
              }}
            />
            {has ? (
              <Row
                danger
                icon={Trash2}
                title="Remove the photo"
                onPress={() => {
                  void remove();
                }}
              />
            ) : null}
          </Group>
        )}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  body: { gap: space.lg, paddingBottom: space.lg },
  preview: {
    alignSelf: "center",
    width: 200,
    height: 200,
    borderRadius: radius.card,
    backgroundColor: color.quiet,
  },
  round: { borderRadius: 100 },
});
