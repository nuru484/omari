import { type ReactNode, useState } from "react";
import { Image, StyleSheet, useWindowDimensions, View } from "react-native";

import { failureText } from "../lib/auth-form";
import { API_URL } from "../lib/runtime";
import {
  CameraRefused,
  type SquarePhoto,
  takeSquarePhoto,
} from "../lib/capture";
import { confirm } from "./confirm";
import { Camera, Image as ImageIcon, Trash2 } from "./icons";
import { Banner, Button, Group, Row, Tile } from "./kit";
import { Sheet } from "./sheet";
import { color, radius, space } from "./theme";
import { toast } from "./toast";

/** A picture the API keeps, as large as the drawer it is in allows. */
function Large({ path }: { path: string }) {
  const { height, width } = useWindowDimensions();
  // Short enough that the drawer opens whole, with what may be done under it.
  const side = Math.min(width - space.lg * 2, height * 0.42);
  return (
    <Image
      source={{ uri: `${API_URL}/v1${path}` }}
      style={[s.large, { width: side, height: side }]}
      resizeMode="contain"
      accessibilityLabel="The photo, large"
      accessibilityIgnoresInvertColors
    />
  );
}

/** A photo seen large in a drawer, for someone who may only look. */
export function PictureSheet({
  footer,
  onClose,
  open,
  path,
  title,
}: {
  /** What can be done with what is shown. */
  footer?: ReactNode;
  onClose: () => void;
  open: boolean;
  /** The photo, as a path under the API. */
  path: string;
  title: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title} footer={footer}>
      <Large path={path} />
    </Sheet>
  );
}

/**
 * The one way a photo is set: the one there now is shown large, and a new
 * one is taken or chosen, framed, seen and sent. The drawer stays until it has gone, so a weak signal never loses
 * the picture.
 */
export function PhotoSheet({
  onClose,
  onRemove,
  onSend,
  open,
  path,
  removeAsk,
  round = false,
  title,
}: {
  onClose: () => void;
  onRemove: () => Promise<unknown>;
  onSend: (photo: Blob) => Promise<unknown>;
  open: boolean;
  /** The photo there now, as a path under the API; none while there is none. */
  path: null | string | undefined;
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
        ) : path ? (
          <>
            <Large path={path} />
            <View style={s.acts}>
              <Tile
                icon={Camera}
                label="Take new"
                onPress={() => {
                  pick("camera");
                }}
              />
              <Tile
                icon={ImageIcon}
                label="Gallery"
                onPress={() => {
                  pick("gallery");
                }}
              />
              <Tile
                danger
                icon={Trash2}
                label="Remove"
                onPress={() => {
                  void remove();
                }}
              />
            </View>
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
  large: {
    alignSelf: "center",
    borderRadius: radius.card,
    backgroundColor: color.quiet,
  },
  acts: { flexDirection: "row", justifyContent: "center", gap: space.lg },
});
