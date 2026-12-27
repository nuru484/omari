import { SHARE_CHANNELS } from "@omari/core";
import { useEffect, useState } from "react";
import {
  Linking,
  Pressable,
  Share,
  StyleSheet,
  type TurboModule,
  TurboModuleRegistry,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";

import { Check, Copy, FileText, Share2 } from "./icons";
import { Button } from "./kit";
import { Sheet } from "./sheet";
import { Text } from "./text";
import { color, font, radius, space, touch } from "./theme";
import { toast } from "./toast";

// React Native still carries the clipboard on the phone's side and no longer
// names it in its types. A package for it would need every phone to be
// given a new build. Null where a build has none: then Copy is not offered.
const clipboard = TurboModuleRegistry.get<
  TurboModule & { setString: (text: string) => void }
>("Clipboard");

interface Shared {
  link: string;
  /** Hands over a file of it instead, where there is one. */
  pdf?: () => void;
  title: string;
  /** What is said beside the link; it may already hold it. */
  words: string;
}

let show: ((shared: Shared) => void) | null = null;

/** Opens the share drawer: the places people send a link to, and the link to copy. */
export const share = (shared: Shared): void => show?.(shared);

/** The one share drawer, over whatever screen asked for it. */
export function ShareHost() {
  // What is shared stays drawn while the drawer goes down.
  const [shared, setShared] = useState<null | Shared>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    show = (next) => {
      setShared(next);
      setCopied(false);
      setOpen(true);
    };
    return () => {
      show = null;
    };
  }, []);
  const close = () => {
    setOpen(false);
  };
  if (!shared) return null;
  const { link, pdf, title, words } = shared;
  return (
    <Sheet open={open} onClose={close} title={title}>
      <View style={s.body}>
        <View style={s.channels}>
          {SHARE_CHANNELS.map(({ color: tone, href, label, mark }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={`Share by ${label}`}
              onPress={() => {
                Linking.openURL(href(link, words, title)).then(close, () => {
                  toast(`${label} could not be opened on this phone.`, "error");
                });
              }}
              style={({ pressed }) => [s.channel, pressed && s.pressed]}
            >
              <View style={[s.mark, { backgroundColor: tone }]}>
                <Svg width={22} height={22} viewBox="0 0 24 24">
                  <Path d={mark} fill={color.onDark} fillRule="evenodd" />
                </Svg>
              </View>
              <Text style={s.label}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={s.copy}>
          <Text style={s.link} numberOfLines={1} selectable>
            {link}
          </Text>
          {clipboard ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copied ? "Link copied" : "Copy the link"}
              accessibilityLiveRegion="polite"
              onPress={() => {
                clipboard.setString(link);
                setCopied(true);
              }}
              style={({ pressed }) => [s.copyButton, pressed && s.pressed]}
            >
              {copied ? (
                <Check size={18} color={color.onPrimary} />
              ) : (
                <Copy size={18} color={color.onPrimary} />
              )}
              <Text style={s.copyText}>{copied ? "Copied" : "Copy"}</Text>
            </Pressable>
          ) : null}
        </View>
        {pdf ? (
          <Button
            icon={FileText}
            label="Send as a PDF"
            tone="secondary"
            onPress={() => {
              close();
              pdf();
            }}
          />
        ) : null}
        <Button
          icon={Share2}
          label="More options"
          tone="secondary"
          onPress={() => {
            // Closing the phone's own list is not a failure.
            Share.share({
              message: words.includes(link) ? words : `${words} ${link}`,
            }).catch(() => undefined);
          }}
        />
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  body: { gap: space.md },
  channels: { flexDirection: "row", flexWrap: "wrap", rowGap: space.lg },
  channel: { width: "33.33%", alignItems: "center", gap: space.sm },
  pressed: { opacity: 0.6 },
  mark: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontSize: font.small, color: color.muted },
  copy: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: space.sm,
    paddingLeft: space.lg,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.edge,
    overflow: "hidden",
  },
  link: { flex: 1, fontSize: font.small, color: color.muted },
  copyButton: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.lg,
    backgroundColor: color.primary,
  },
  copyText: { fontSize: font.body, fontWeight: "500", color: color.onPrimary },
});
