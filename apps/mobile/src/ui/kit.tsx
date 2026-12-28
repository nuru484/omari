import { dotColour } from "@omari/core";
import {
  ArrowLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  CloudOff,
  type LucideIcon,
  Minus,
  Package,
  Pencil,
  Phone,
  Search,
  ShieldCheck,
  Maximize2,
} from "./icons";
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  TextInput as RNTextInput,
  StyleSheet,
  type TextInputProps,
  View,
  type ViewStyle,
  useWindowDimensions,
} from "react-native";
import { RefreshControl, ScrollView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { StatusBar } from "expo-status-bar";

import { look } from "../lib/look";
import { BrandLogo, BrandMark } from "./brand";
import { Pic } from "./pic";
import { Text, TextInput } from "./text";
import { color, font, radius, space, touch } from "./theme";

// Asked once: a person who turned motion down gets none of ours.
let calm = false;
void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
  calm = reduced;
});

/**
 * What a thing does under a thumb: it gives a little, at once, and springs
 * back. The scale goes on an Animated.View around the pressable.
 */
function usePress() {
  const [scale] = useState(() => new Animated.Value(1));
  const to = (value: number) => () => {
    if (calm) return;
    Animated.spring(scale, {
      bounciness: 0,
      speed: 40,
      toValue: value,
      useNativeDriver: true,
    }).start();
  };
  return { onPressIn: to(0.97), onPressOut: to(1), scale };
}

/**
 * Something arrives: it rises a little as it fades in, once. A screen's
 * body does it whole; the parts of Home come one after another by `index`,
 * and past the eighth they come together, so nothing takes seconds to settle.
 */
export function Enter({
  children,
  index = 0,
  style,
}: {
  children: ReactNode;
  index?: number;
  style?: ViewStyle;
}) {
  const [shown] = useState(() => new Animated.Value(calm ? 1 : 0));
  useEffect(() => {
    Animated.timing(shown, {
      delay: Math.min(index, 8) * 45,
      duration: 260,
      toValue: 1,
      useNativeDriver: true,
    }).start();
  }, [index, shown]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: shown,
          transform: [
            {
              translateY: shown.interpolate({
                inputRange: [0, 1],
                outputRange: [10, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Inside the tabs a screen has nothing to go back to: its bar shows the mark. */
export const InTabs = createContext(false);
/** Inside a screen already drawn, loading fills only what is missing. */
const InScreen = createContext(false);
/**
 * What a card lies on. On grey it is white with no edge; on a white page
 * it has a thin one, and a list there is not in a card at all. Inside a
 * card already, its parts lie flat.
 */
export const Ground = createContext<"card" | "grey" | "white">("white");

/** Scrolls the field being typed in above the keyboard; fields call it on focus. */
const RevealContext = createContext<() => void>(() => undefined);

/**
 * A screen: a way back, a large title that scrolls away with the page, and
 * the body. `ground` is grey for cards and details, white for lists and
 * forms. `quiet` leaves the title out for a page whose own top says what
 * it is. `onRefresh` makes the body pull to refresh. `footer` holds the
 * primary action in thumb reach.
 */
export function Screen({
  centred = false,
  children,
  footer,
  ground = "white",
  logo = false,
  onBack,
  onRefresh,
  quiet = false,
  right,
  subtitle,
  title,
}: {
  /**
   * For signing in and up: only a way back, and under it the logo, the
   * title and a short form in the middle of the screen.
   */
  centred?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  ground?: "grey" | "white";
  /** The logo in place of the title, for a screen named after Omari itself. */
  logo?: boolean;
  onBack?: () => void;
  onRefresh?: () => Promise<void>;
  /** The title is only read out. */
  quiet?: boolean;
  right?: ReactNode;
  subtitle?: string;
  title: string;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
  const tabbed = useContext(InTabs);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const page = {
    backgroundColor: ground === "grey" ? color.bg : color.surface,
  };
  const back = onBack && !tabbed;

  // Android draws edge to edge, so the window does not shrink for the
  // keyboard: this keeps the focused field just above it.
  const reveal = useCallback((keyboardTop = Keyboard.metrics()?.screenY) => {
    const input = RNTextInput.State.currentlyFocusedInput();
    if (!input || keyboardTop === undefined) return;
    input.measureInWindow((_x, y, _w, height) => {
      const over = y + height + space.xl - keyboardTop;
      if (over > 0)
        scroll.current?.scrollTo({ y: offset.current + over, animated: true });
    });
  }, []);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (event) => {
      reveal(event.endCoordinates.screenY);
    });
    return () => {
      shown.remove();
    };
  }, [reveal]);

  const words = (
    <View style={s.headWords}>
      {logo ? (
        <BrandLogo height={32} />
      ) : (
        <Text style={s.title} accessibilityRole="header">
          {title}
        </Text>
      )}
      {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
    </View>
  );
  const named = !centred && !quiet;

  return (
    <View style={[s.fill, page, { paddingTop: insets.top }]}>
      <StatusBar style={look === "dark" ? "light" : "dark"} />
      {back || right ? (
        <View style={s.bar}>
          {back ? (
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={8}
              style={({ pressed }) => [s.back, pressed && s.pressed]}
            >
              <ArrowLeft size={24} color={color.text} />
            </Pressable>
          ) : named ? (
            words
          ) : null}
          <View style={s.barEnd}>{right}</View>
        </View>
      ) : null}
      <KeyboardAvoidingView behavior="padding" style={[s.fill, page]}>
        <RevealContext.Provider
          value={() => {
            setTimeout(() => {
              reveal();
            }, 120);
          }}
        >
          <ScrollView
            ref={scroll}
            contentContainerStyle={[
              s.body,
              !back && !right && s.bodyTop,
              centred && s.bodyCentred,
              {
                paddingBottom:
                  space.xxl + (footer || tabbed ? 0 : insets.bottom),
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={32}
            onScroll={(event) => {
              offset.current = event.nativeEvent.contentOffset.y;
            }}
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  colors={[color.primary]}
                  tintColor={color.primary}
                  onRefresh={() => {
                    setRefreshing(true);
                    void onRefresh().finally(() => {
                      setRefreshing(false);
                    });
                  }}
                />
              ) : undefined
            }
          >
            <Enter style={s.arrives}>
              {centred ? (
                <View style={s.centredHead}>
                  <BrandLogo height={40} />
                  <Text style={s.centredTitle} accessibilityRole="header">
                    {title}
                  </Text>
                </View>
              ) : named && (back || !right) ? (
                words
              ) : null}
              <Ground.Provider value={ground}>
                <InScreen.Provider value={true}>{children}</InScreen.Provider>
              </Ground.Provider>
            </Enter>
          </ScrollView>
          {footer ? (
            <View
              style={[
                s.footer,
                { paddingBottom: space.md + (tabbed ? 0 : insets.bottom) },
              ]}
            >
              {footer}
            </View>
          ) : null}
        </RevealContext.Provider>
      </KeyboardAvoidingView>
    </View>
  );
}

/** A round button at the end of the bar, such as the bell. */
export function BarButton({
  children,
  label,
  onPress,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [s.barButton, pressed && s.barButtonPressed]}
    >
      {children}
    </Pressable>
  );
}

type ButtonTone = "primary" | "secondary" | "text" | "danger";

/**
 * 48 high. One primary per screen. A disabled button says why underneath,
 * and a busy one keeps its width while the spinner shows.
 */
export function Button({
  busy = false,
  disabledReason,
  icon: Icon,
  label,
  onPress,
  style,
  tone = "primary",
}: {
  busy?: boolean;
  /** Set to disable the button; the reason is shown under it. */
  disabledReason?: string | undefined;
  icon?: LucideIcon;
  label: string;
  onPress: () => void;
  style?: ViewStyle;
  tone?: ButtonTone;
}) {
  const disabled = disabledReason !== undefined;
  const fg = disabled
    ? color.offText
    : tone === "danger"
      ? color.danger
      : tone === "text"
        ? color.link
        : tone === "secondary"
          ? color.text
          : color.onPrimary;
  const press = usePress();
  return (
    <Animated.View style={[style, { transform: [{ scale: press.scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: disabled || busy, busy }}
        accessibilityHint={disabledReason}
        disabled={disabled || busy}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => [
          s.button,
          tone === "text" ? null : s[`button_${tone}`],
          disabled && tone !== "text" && s.buttonOff,
          pressed && (tone === "primary" ? s.buttonPressed : s.pressed),
        ]}
      >
        <View style={[s.buttonRow, busy && s.hidden]}>
          {Icon ? <Icon size={20} color={fg} /> : null}
          <Text style={[s.buttonText, { color: fg }]}>{label}</Text>
        </View>
        {busy ? <ActivityIndicator color={fg} style={s.spinner} /> : null}
      </Pressable>
      {disabledReason ? <Text style={s.reason}>{disabledReason}</Text> : null}
    </Animated.View>
  );
}

/** Label above, value, help below, and an error with an icon in its place. */
export function Field({
  error,
  help,
  hideLabel = false,
  label,
  onFocus,
  right,
  ...props
}: TextInputProps & {
  error?: string | undefined;
  help?: string;
  /** The placeholder says it: the label is only read out. */
  hideLabel?: boolean;
  label: string;
  /** A small button inside the box, at its end. */
  right?: ReactNode;
}) {
  const reveal = useContext(RevealContext);
  const [focused, setFocused] = useState(false);
  const off = props.editable === false;
  // A box with no name of its own over it is for finding something.
  const search = hideLabel && !props.multiline;
  return (
    <View style={s.field}>
      {hideLabel ? null : <Text style={s.fieldLabel}>{label}</Text>}
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={color.hint}
          {...props}
          style={[
            s.input,
            focused && s.inputFocused,
            error ? s.inputError : null,
            off && s.inputOff,
            right ? s.inputWithRight : null,
            search && s.inputSearch,
            props.multiline && s.inputTall,
          ]}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
            reveal();
          }}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
        />
        {search ? (
          <View style={s.inputLeft} pointerEvents="none">
            <Search size={20} color={color.muted} />
          </View>
        ) : null}
        {right ? <View style={s.inputRight}>{right}</View> : null}
      </View>
      {error ? (
        <View style={s.fieldError} accessibilityLiveRegion="polite">
          <CircleAlert size={16} color={color.danger} />
          <Text style={s.fieldErrorText}>{error}</Text>
        </View>
      ) : help ? (
        <Text style={s.help}>{help}</Text>
      ) : null}
    </View>
  );
}

/**
 * Six boxes, one a digit, that are one field underneath: a PIN or a texted
 * code. The sixth digit sends it, so nobody hunts for a button.
 */
export function DigitBoxes({
  busy = false,
  error,
  hidden = false,
  label,
  onChange,
  onFull,
  value,
  ...props
}: {
  busy?: boolean;
  error?: string | undefined;
  /** A PIN shows dots; a texted code shows its digits. */
  hidden?: boolean;
  label: string;
  onChange: (digits: string) => void;
  onFull: (digits: string) => void;
  value: string;
} & Pick<TextInputProps, "autoComplete" | "textContentType">) {
  const reveal = useContext(RevealContext);
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.field}>
      <View>
        <View style={s.boxes} pointerEvents="none">
          {[0, 1, 2, 3, 4, 5].map((at) => {
            const digit = value.charAt(at);
            const next = focused && at === Math.min(value.length, 5);
            return (
              <View
                key={at}
                style={[
                  s.box,
                  next && s.boxNext,
                  error ? s.boxError : null,
                  busy && s.disabled,
                ]}
              >
                {digit && hidden ? (
                  <View style={s.boxDot} />
                ) : (
                  <Text style={s.boxText}>{digit}</Text>
                )}
              </View>
            );
          })}
        </View>
        {/* Over the boxes and seen through: what is really typed into. */}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={(text) => {
            // Left editable while it checks: shutting it would drop the keyboard.
            if (busy) return;
            const digits = text.replace(/\D/g, "").slice(0, 6);
            onChange(digits);
            if (digits.length === 6) onFull(digits);
          }}
          keyboardType="number-pad"
          maxLength={6}
          autoFocus
          caretHidden
          secureTextEntry={hidden}
          autoComplete="off"
          textContentType="none"
          {...props}
          style={s.boxInput}
          onFocus={() => {
            setFocused(true);
            reveal();
          }}
          onBlur={() => {
            setFocused(false);
          }}
        />
      </View>
      {error ? (
        <View
          style={[s.fieldError, { justifyContent: "center" }]}
          accessibilityLiveRegion="polite"
        >
          <CircleAlert size={16} color={color.danger} />
          <Text style={s.boxProblem}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const BANNER = {
  info: { bg: color.primarySoft, fg: color.link, icon: CircleAlert },
  offline: { bg: color.quiet, fg: color.text, icon: CloudOff },
  warning: { bg: color.waitingSoft, fg: color.waiting, icon: CircleAlert },
  danger: { bg: color.dangerSoft, fg: color.danger, icon: CircleAlert },
} as const;

/** A slim bar that says a standing condition. It never blocks the screen. */
export function Banner({
  actionLabel,
  onAction,
  text,
  tone = "info",
}: {
  actionLabel?: string;
  onAction?: () => void;
  text: string;
  tone?: keyof typeof BANNER;
}) {
  const { bg, fg, icon: Icon } = BANNER[tone];
  return (
    <View
      style={[s.banner, { backgroundColor: bg }]}
      accessibilityLiveRegion="polite"
    >
      <Icon size={20} color={fg} />
      <Text style={[s.bannerText, { color: fg }]}>{text}</Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          hitSlop={12}
          style={({ pressed }) => [s.bannerAction, pressed && s.pressed]}
        >
          <Text style={[s.bannerActionText, { color: fg }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/*
 * The status language (UI-SPEC 3.4). Never colour alone: always the word,
 * with an icon. Confirmed is money the provider verified; Recorded is money
 * the merchant says they took, and the two never look alike.
 */
const STATUS = {
  paid: { bg: color.paidSoft, fg: color.paid, icon: CircleCheck, word: "Paid" },
  confirmed: {
    bg: color.paidSoft,
    fg: color.paid,
    icon: ShieldCheck,
    word: "Confirmed",
  },
  recorded: {
    bg: color.surface,
    fg: color.muted,
    icon: Pencil,
    word: "Recorded",
  },
  waiting: {
    bg: color.waitingSoft,
    fg: color.waiting,
    icon: Clock,
    word: "Waiting",
  },
  checking: {
    bg: color.waitingSoft,
    fg: color.waiting,
    icon: Clock,
    word: "Checking",
  },
  failed: {
    bg: color.dangerSoft,
    fg: color.danger,
    icon: CircleX,
    word: "Failed",
  },
  expired: {
    bg: color.surface,
    fg: color.muted,
    icon: Clock,
    word: "Expired",
  },
  attention: {
    bg: color.waitingSoft,
    fg: color.waiting,
    icon: CircleAlert,
    word: "Needs attention",
  },
  unsynced: {
    bg: color.surface,
    fg: color.muted,
    icon: CloudOff,
    word: "Waiting to sync",
  },
  held: {
    bg: color.waitingSoft,
    fg: color.waiting,
    icon: Clock,
    word: "With a manager",
  },
} as const;
export type Status = keyof typeof STATUS;

export function StatusBadge({ status }: { status: Status }) {
  const { bg, fg, icon: Icon, word } = STATUS[status];
  return (
    <View
      style={[
        s.badge,
        {
          backgroundColor: bg,
          borderColor: bg === color.surface ? color.line : bg,
        },
      ]}
    >
      <Icon size={14} color={fg} />
      <Text style={[s.badgeText, { color: fg }]}>{word}</Text>
    </View>
  );
}

/** Label left, amount right. The amount is never cut: the label gives way. */
export function MoneyLine({
  amount,
  label,
  total = false,
  whole = false,
}: {
  amount: string;
  label: string;
  total?: boolean;
  /** The label is a name someone gave: it wraps as far as it needs, and is never cut. */
  whole?: boolean;
}) {
  return (
    <View style={[s.moneyLine, total && s.moneyTotal]}>
      <Text
        style={[s.moneyLabel, total && s.strong]}
        {...(whole ? {} : { numberOfLines: 2 })}
      >
        {label}
      </Text>
      <Text style={[s.moneyAmount, total && s.moneyAmountTotal]}>{amount}</Text>
    </View>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const ground = useContext(Ground);
  return (
    <Ground.Provider value="card">
      <View style={[s.card, ground !== "grey" && s.edged, style]}>
        {children}
      </View>
    </Ground.Provider>
  );
}

const InGroup = createContext(false);

/**
 * Rows that belong together: in one white card on a grey page, and simply
 * one under another on a white one.
 */
export function Group({ children }: { children: ReactNode }) {
  const ground = useContext(Ground);
  return (
    <InGroup.Provider value={true}>
      <View style={ground === "grey" ? s.group : s.groupFlat}>{children}</View>
    </InGroup.Provider>
  );
}

/** The one dark surface on a screen: what matters most there, said large. */
export function Hero({ children }: { children: ReactNode }) {
  return <View style={s.hero}>{children}</View>;
}

/** One of a few things done many times a day: a round button with its word under it. */
export function Tile({
  danger = false,
  icon: Icon,
  label,
  onPress,
  strong = false,
}: {
  /** Takes something away: red. */
  danger?: boolean;
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  /** The one done most: filled with gold. */
  strong?: boolean;
}) {
  const press = usePress();
  return (
    <Animated.View
      style={[s.tileWrap, { transform: [{ scale: press.scale }] }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={s.tile}
      >
        <View style={[s.tileMark, strong && s.tileStrong]}>
          <Icon
            size={23}
            color={danger ? color.danger : color.text}
            strokeWidth={1.9}
          />
        </View>
        <Text
          style={[s.tileLabel, danger && { color: color.danger }]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** How a row's last words read: plain, good, waiting or wrong. */
export type Tone = "bad" | "good" | "plain" | "wait";

/**
 * One line of a list, whatever the list is of: a mark, what it is, a word
 * about it, and at the end its figure and where it stands.
 */
export function Row({
  danger = false,
  detail,
  dot = false,
  end,
  endNote,
  endTone = "plain",
  icon: Icon,
  onPress,
  picture,
  tint,
  title,
}: {
  /** Something that takes away: said in red. */
  danger?: boolean;
  detail?: string;
  /** Its initials in a soft circle, as a list of things or people has. */
  dot?: boolean;
  /** What the eye looks for: an amount, or how many. */
  end?: string;
  /** Under the figure, such as where a payment stands. */
  endNote?: string;
  endTone?: Tone;
  icon?: LucideIcon;
  /** None for a line that is only read. */
  onPress?: () => void;
  /** Its photo in place of the initials, as a path under the API. */
  picture?: null | string | undefined;
  /** The icon's colour, where each row's stands for something of its own. */
  tint?: string;
  title: string;
}) {
  const grouped = useContext(InGroup);
  const ground = useContext(Ground);
  // A line of a menu: a small mark in its own colour and one word.
  const menu = tint !== undefined;
  // One that opens a page keeps to a line of each, however long its words:
  // the page says the rest. One only read here has nowhere else to say it.
  const line = onPress && !danger ? { numberOfLines: 1 } : {};
  const row = (
    <Pressable
      {...(onPress ? { accessibilityRole: "button" as const, onPress } : {})}
      disabled={!onPress}
      style={({ pressed }) => [
        s.row,
        menu && s.rowMenu,
        ground !== "grey" && s.rowFlat,
        pressed && s.rowPressed,
      ]}
    >
      {Icon && menu ? (
        <Icon
          size={20}
          color={danger ? color.danger : tint}
          strokeWidth={2.1}
        />
      ) : Icon ? (
        <View style={[s.mark, s.markIcon, danger && s.markDanger]}>
          <Icon size={20} color={danger ? color.danger : color.link} />
        </View>
      ) : dot ? (
        <Pic
          path={picture}
          style={s.mark}
          instead={
            <View style={s.mark}>
              <Text style={s.initialsText}>{initials(title) || "#"}</Text>
            </View>
          }
        />
      ) : null}
      <View style={s.rowText}>
        <Text style={[s.rowTitle, danger && s.tone_bad]} {...line}>
          {title}
        </Text>
        {detail ? (
          <Text style={s.rowDetail} {...line}>
            {detail}
          </Text>
        ) : null}
      </View>
      {end || endNote ? (
        <View
          style={[s.rowEnd, [detail, endNote].some(Boolean) && s.rowEndTop]}
        >
          {end ? (
            <Text style={s.rowFigure} {...line}>
              {end}
            </Text>
          ) : null}
          {endNote ? (
            <Text style={[s.rowNote, s[`tone_${endTone}`]]} {...line}>
              {endNote}
            </Text>
          ) : null}
        </View>
      ) : onPress && !danger && !dot && !menu ? (
        <ChevronRight size={20} color={color.muted} />
      ) : null}
    </Pressable>
  );
  // Alone, a row is a list of one.
  return grouped ? row : <Group>{row}</Group>;
}

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .map((word) => word.charAt(0).toUpperCase())
    .filter((_, at, all) => at === 0 || at === all.length - 1)
    .join("");

/** One person in a list of people, as a phone's own contacts read, with a way to call them. */
export function PersonRow({
  name,
  onCall,
  onPress,
  phone,
}: {
  name: string;
  onCall: () => void;
  onPress: () => void;
  phone: string;
}) {
  const ground = useContext(Ground);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${phone}`}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        ground === "white" && s.rowFlat,
        pressed && s.rowPressed,
      ]}
    >
      <View style={s.mark}>
        <Text style={s.initialsText}>{initials(name) || "#"}</Text>
      </View>
      <View style={s.rowText}>
        <Text style={s.rowTitle} numberOfLines={1}>
          {name}
        </Text>
        <Text style={s.rowDetail}>{phone}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Call ${name}`}
        hitSlop={8}
        onPress={onCall}
        style={({ pressed }) => [s.call, pressed && s.pressed]}
      >
        <Phone size={18} color={color.text} />
      </Pressable>
    </Pressable>
  );
}

/** Small capitals over a part of the page, with the one thing done to it at its end. */
export function ListTitle({
  act,
  children,
}: {
  act?: { label: string; onPress: () => void };
  children: string;
}) {
  return (
    <View style={s.capsLine}>
      <Text style={s.caps} accessibilityRole="header">
        {children}
      </Text>
      {act ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={act.onPress}
        >
          {({ pressed }) => (
            <Text style={[s.capsAct, pressed && s.pressed]}>{act.label}</Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * What the cashier taps to sell one. The name takes up to two lines and the
 * price is never cut. In the basket it carries its count and a way back.
 */
export function ProductRow({
  count,
  name,
  onAdd,
  onRemove,
  price,
  stock,
  stockTone = "normal",
}: {
  count: number;
  name: string;
  onAdd: () => void;
  onRemove: () => void;
  price: string;
  stock: string;
  stockTone?: "normal" | "negative";
}) {
  return (
    <View style={[s.product, count > 0 && s.productIn]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${name}, ${price}`}
        onPress={onAdd}
        style={({ pressed }) => [s.productMain, pressed && s.pressed]}
      >
        <View style={s.rowText}>
          <Text style={s.rowTitle} numberOfLines={2}>
            {name}
          </Text>
          <Text style={[s.help, stockTone === "negative" && s.negative]}>
            {stock}
          </Text>
        </View>
        <Text style={s.productPrice}>{price}</Text>
      </Pressable>
      {count > 0 ? (
        <View style={s.productCount}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove one ${name}`}
            onPress={onRemove}
            style={({ pressed }) => [s.countButton, pressed && s.pressed]}
          >
            <Minus size={20} color={color.link} />
          </Pressable>
          <Text
            style={s.countText}
            accessibilityLabel={`${String(count)} in basket`}
          >
            {count}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * What the counter taps to sell one, as on the web: its picture, or two
 * letters in its own colour, then its name on up to two lines and its price
 * on a line of its own. In the basket it carries its count, and a way back.
 */
export function ProductTile({
  count,
  hue,
  name,
  left,
  onAdd,
  onLook,
  onRemove,
  picture,
  price,
  width,
  warn = false,
}: {
  count: number;
  /** What the colour is fixed by: a category, or the name where it has none. */
  hue: string;
  /** Its unit and how many are left: "piece, 12 left". */
  left: string;
  name: string;
  onAdd: () => void;
  /** Shows its photo large; offered where it has one. */
  onLook: () => void;
  onRemove: () => void;
  /** Its photo, as a path under the API. */
  picture?: null | string;
  price: string;
  width: number;
  /** The book says less than nothing is left: said in words, not colour alone. */
  warn?: boolean;
}) {
  const press = usePress();
  return (
    <Animated.View style={{ width, transform: [{ scale: press.scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${name}, ${price}${count > 0 ? `, ${String(count)} in basket` : ""}`}
        onPress={onAdd}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={[s.sellTile, count > 0 && s.sellTileIn]}
      >
        <Pic
          path={picture}
          style={s.sellPicture}
          instead={
            <View
              style={[s.sellMark, { backgroundColor: `${dotColour(hue)}1F` }]}
            >
              <Text
                style={[
                  s.sellLetters,
                  // Its colour is made to be read on white.
                  { color: look === "dark" ? color.label : dotColour(hue) },
                ]}
              >
                {initials(name) || name.slice(0, 2)}
              </Text>
            </View>
          }
        />
        <View style={s.sellWords}>
          <Text style={s.sellName} numberOfLines={2}>
            {name}
          </Text>
          <Text style={s.sellPrice} numberOfLines={1}>
            {price}
          </Text>
          <Text style={[s.sellLeft, warn && s.negative]} numberOfLines={1}>
            {warn ? "Check stock" : left}
          </Text>
        </View>
      </Pressable>
      {picture ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`See ${name} larger`}
          hitSlop={8}
          onPress={onLook}
          style={({ pressed }) => [s.sellLook, pressed && s.pressed]}
        >
          <Maximize2 size={14} color={color.onDark} />
        </Pressable>
      ) : null}
      {count > 0 ? (
        <>
          <View style={s.sellCount} pointerEvents="none">
            <Text style={s.sellCountText}>{count}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove one ${name}`}
            hitSlop={8}
            onPress={onRemove}
            style={({ pressed }) => [s.sellLess, pressed && s.pressed]}
          >
            <Minus size={15} color={color.text} />
          </Pressable>
        </>
      ) : null}
    </Animated.View>
  );
}

/** The same small capitals, over a part of a form. */
export function SectionTitle({ children }: { children: string }) {
  return <ListTitle>{children}</ListTitle>;
}

export function Body({
  children,
  muted = false,
}: {
  children: ReactNode;
  muted?: boolean;
}) {
  return <Text style={[s.text, muted && s.mutedText]}>{children}</Text>;
}

/** A few ways to narrow a list, on one low line: the chosen one is filled. */
export function Pills<T extends string>({
  onChange,
  options,
  value,
}: {
  onChange: (value: T) => void;
  options: readonly { label: string; value: T }[];
  value: T;
}) {
  const ground = useContext(Ground);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={s.pillsOut}
      contentContainerStyle={s.pills}
      accessibilityRole="radiogroup"
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            hitSlop={6}
            onPress={() => {
              onChange(option.value);
            }}
            style={[s.pill, ground === "grey" && s.pillGrey, on && s.pillOn]}
          >
            <Text style={[s.pillText, on && s.pillTextOn]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** One sentence and the list's main action: an empty list keeps its action. */
export function Empty({ action, text }: { action?: ReactNode; text: string }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyMark}>
        <Package size={44} strokeWidth={1.3} color={color.muted} />
      </View>
      <Text style={[s.text, s.mutedText, s.centred]}>{text}</Text>
      {action}
    </View>
  );
}

type LoadingKind =
  "detail" | "form" | "home" | "list" | "mark" | "qr" | "tiles";

/** What is coming, drawn as grey shapes the size and place of the real thing. */
function Outline({ kind }: { kind: LoadingKind }) {
  const { width } = useWindowDimensions();
  const three = Math.floor((width - space.lg * 2 - 16) / 3);
  const two = Math.floor((width - space.lg * 2 - 10) / 2);
  const rows = (count: number) =>
    Array.from({ length: count }, (_, at) => (
      <View key={at} style={[s.row, s.rowFlat]}>
        <Skeleton height={42} width={42} round />
        <View style={[s.rowText, { gap: space.sm }]}>
          <Skeleton height={14} width={at % 2 === 0 ? "62%" : "48%"} />
          <Skeleton height={11} width={at % 3 === 0 ? "36%" : "44%"} />
        </View>
      </View>
    ));
  if (kind === "tiles")
    return (
      <>
        <Skeleton height={52} />
        <View style={s.outlineLine}>
          <Skeleton height={16} width={72} />
          <Skeleton height={16} width={88} />
          <Skeleton height={16} width={64} />
        </View>
        <View style={s.outlineGrid}>
          {Array.from({ length: 6 }, (_, at) => (
            <Skeleton key={at} height={two * 1.35} width={two} />
          ))}
        </View>
      </>
    );
  if (kind === "home")
    return (
      <>
        <View style={s.outlineHead}>
          <Skeleton height={26} width={120} corner={13} />
          <Skeleton height={40} width="52%" />
          <View style={[s.outlineLine, { gap: space.xxl }]}>
            {[0, 1, 2].map((at) => (
              <Skeleton key={at} height={56} width={56} round />
            ))}
          </View>
        </View>
        <View style={s.outlineLine}>
          <Skeleton height={128} width={168} corner={radius.card} />
          <Skeleton height={128} width={168} corner={radius.card} />
        </View>
        {rows(3)}
      </>
    );
  if (kind === "qr")
    return (
      <View style={s.outlineHead}>
        <Skeleton height={three * 2.6} width={three * 2.6} />
        <Skeleton height={16} width="44%" />
      </View>
    );
  if (kind === "detail")
    return (
      <>
        <View style={s.outlineHead}>
          <Skeleton height={14} width="28%" />
          <Skeleton height={36} width="56%" />
        </View>
        {[0, 1, 2, 3].map((at) => (
          <View key={at} style={s.outlinePair}>
            <Skeleton height={14} width="38%" />
            <Skeleton height={14} width="22%" />
          </View>
        ))}
        <Skeleton height={52} />
      </>
    );
  if (kind === "form")
    return (
      <>
        {[0, 1, 2].map((at) => (
          <View key={at} style={s.field}>
            <Skeleton height={13} width="34%" />
            <Skeleton height={52} />
          </View>
        ))}
        <Skeleton height={52} />
      </>
    );
  return <>{rows(6)}</>;
}

/**
 * While something is read: the outline of what is coming, so the page does
 * not change shape when it arrives. Alone it draws the way back as well;
 * inside a screen, only the part that is missing.
 */
export function Loading({
  kind = "list",
  label,
}: {
  kind?: LoadingKind;
  /** Read out; the outline says it to the eye. */
  label: string;
}) {
  const inside = useContext(InScreen);
  const tabbed = useContext(InTabs);
  const insets = useSafeAreaInsets();
  const outline = (
    <View
      style={s.arrives}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <Outline kind={kind} />
    </View>
  );
  if (inside) return outline;
  if (kind === "mark")
    return (
      <View
        style={[s.fill, s.loadingMark]}
        accessibilityRole="progressbar"
        accessibilityLabel={label}
      >
        <BrandMark size={72} />
      </View>
    );
  return (
    <View style={[s.fill, { paddingTop: insets.top }]}>
      {tabbed ? null : (
        <View style={s.bar}>
          <View style={s.back}>
            <ArrowLeft size={24} color={color.hint} />
          </View>
        </View>
      )}
      <View style={[s.fill, s.body, tabbed && s.bodyTop]}>
        {kind === "home" ? null : (
          <View style={{ marginBottom: space.lg }}>
            <Skeleton height={28} width="44%" />
          </View>
        )}
        {outline}
      </View>
    </View>
  );
}

/**
 * The place of something that is coming, held at its size so nothing jumps
 * when it arrives. It breathes rather than spins.
 */
export function Skeleton({
  corner = radius.control,
  height,
  round = false,
  width = "100%",
}: {
  corner?: number;
  height: number;
  round?: boolean;
  width?: `${number}%` | number;
}) {
  const [breath] = useState(() => new Animated.Value(0.55));
  useEffect(() => {
    if (calm) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          duration: 700,
          toValue: 1,
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          duration: 700,
          toValue: 0.55,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [breath]);
  return (
    <Animated.View
      style={[
        s.skeleton,
        {
          borderRadius: round ? height / 2 : corner,
          height,
          opacity: breath,
          width,
        },
      ]}
    />
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.surface },
  bar: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
  },
  barEnd: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: space.sm,
  },
  barButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
  barButtonPressed: { backgroundColor: color.quiet },
  back: {
    width: 40,
    height: 44,
    marginLeft: -4,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  headWords: { gap: 2, flexShrink: 1 },
  title: {
    fontSize: font.title,
    fontWeight: "700",
    lineHeight: 31,
    letterSpacing: -0.4,
    color: color.text,
  },
  subtitle: { fontSize: 14, lineHeight: 20, color: color.muted },
  arrives: { gap: space.lg },
  body: { paddingHorizontal: space.lg, paddingTop: space.sm },
  bodyTop: { paddingTop: space.lg },
  bodyCentred: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: space.xl,
  },
  centredHead: { alignItems: "center", gap: space.lg, marginBottom: space.sm },
  centredTitle: {
    fontSize: font.title,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: color.text,
    textAlign: "center",
  },
  outlineLine: { flexDirection: "row", gap: space.md },
  outlineGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  outlineHead: {
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.xl,
  },
  outlinePair: { flexDirection: "row", justifyContent: "space-between" },
  pillsOut: { marginHorizontal: -space.lg },
  pills: { gap: space.sm, paddingHorizontal: space.lg },
  pill: {
    height: 38,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: 19,
    backgroundColor: color.quiet,
  },
  pillGrey: { backgroundColor: color.surface },
  pillOn: { backgroundColor: color.strong },
  pillText: { fontSize: 14, color: color.text },
  pillTextOn: { color: color.onStrong },
  footer: {
    gap: 10,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: color.surface,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.45 },
  hidden: { opacity: 0 },
  button: {
    minHeight: 48,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
  },
  button_primary: { backgroundColor: color.primary },
  button_secondary: {
    backgroundColor: color.surface,
    borderColor: color.edge,
  },
  button_danger: {
    backgroundColor: color.dangerSoft,
  },
  buttonOff: { backgroundColor: color.off, borderColor: color.off },
  buttonPressed: { backgroundColor: color.primaryPressed },
  buttonRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttonText: { fontSize: font.body, fontWeight: "500", textAlign: "center" },
  spinner: { position: "absolute" },
  reason: {
    marginTop: 6,
    fontSize: font.small,
    color: color.muted,
    textAlign: "center",
  },
  field: { gap: 7 },
  fieldLabel: { fontSize: font.small, lineHeight: 19, color: color.label },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: color.edge,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    fontSize: font.body,
    color: color.text,
    backgroundColor: color.surface,
  },
  inputTall: {
    minHeight: 112,
    paddingTop: 13,
    paddingBottom: 13,
    textAlignVertical: "top",
  },
  inputSearch: { paddingLeft: 44 },
  inputWithRight: { paddingRight: touch + space.xs },
  inputLeft: {
    position: "absolute",
    left: 14,
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  inputRight: { position: "absolute", right: 0, top: 0, bottom: 0 },
  inputFocused: { borderColor: color.text },
  inputError: { borderColor: color.danger },
  inputOff: {
    backgroundColor: color.off,
    borderColor: color.off,
    color: color.muted,
  },
  mark: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.quiet,
  },
  markIcon: { backgroundColor: color.primarySoft },
  markDanger: { backgroundColor: color.dangerSoft },
  initialsText: { fontSize: 14.5, fontWeight: "500", color: color.text },
  call: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: color.line,
  },
  capsLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    marginTop: space.sm,
    marginBottom: -space.xs,
  },
  caps: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 17,
    letterSpacing: 0.9,
    color: color.caps,
    textTransform: "uppercase",
  },
  capsAct: { fontSize: 13.5, fontWeight: "500", color: color.link },
  boxes: { flexDirection: "row", gap: space.sm },
  box: {
    flex: 1,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.edge,
    backgroundColor: color.surface,
  },
  boxNext: { borderColor: color.text, borderWidth: 1.5 },
  boxError: { borderColor: color.danger },
  boxDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: color.text,
  },
  boxText: { fontSize: 22, fontWeight: "600", color: color.text },
  boxProblem: { fontSize: font.small, color: color.danger },
  boxInput: { ...StyleSheet.absoluteFill, opacity: 0.02 },
  fieldError: { flexDirection: "row", alignItems: "center", gap: 6 },
  fieldErrorText: { flex: 1, fontSize: font.small, color: color.danger },
  help: { fontSize: 13, lineHeight: 18, color: color.muted },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: touch,
    paddingVertical: space.md,
    paddingHorizontal: 14,
    borderRadius: radius.card,
  },
  bannerText: {
    flex: 1,
    fontSize: font.small,
    lineHeight: 20,
    fontWeight: "500",
  },
  bannerAction: { minHeight: 32, justifyContent: "center" },
  bannerActionText: { fontSize: font.small, fontWeight: "700" },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: 10,
    paddingVertical: space.xs,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeText: { fontSize: 13, fontWeight: "600" },
  moneyLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.lg,
    paddingVertical: 5,
  },
  moneyTotal: {
    borderTopWidth: 1,
    borderColor: color.line,
    marginTop: space.xs,
    paddingTop: 14,
  },
  moneyLabel: { flex: 1, minWidth: 0, fontSize: 14, color: color.muted },
  moneyAmount: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: "500",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  moneyAmountTotal: { fontSize: font.section, fontWeight: "700" },
  strong: { fontWeight: "700", color: color.text },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.md,
  },
  edged: { borderWidth: 1, borderColor: color.line },
  group: {
    paddingVertical: 6,
    borderRadius: radius.card,
    overflow: "hidden",
    backgroundColor: color.surface,
  },
  groupFlat: { gap: 0 },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 10,
    paddingHorizontal: space.lg,
  },
  rowFlat: { marginHorizontal: -space.lg },
  rowMenu: { minHeight: 50, gap: space.lg },
  rowPressed: { backgroundColor: color.quiet },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: {
    fontSize: font.body,
    lineHeight: 21,
    color: color.text,
  },
  rowDetail: { fontSize: 12.5, lineHeight: 18, color: color.muted },
  rowEnd: {
    flexShrink: 0,
    maxWidth: "50%",
    alignItems: "flex-end",
    gap: 1,
  },
  rowEndTop: { alignSelf: "flex-start" },
  rowFigure: {
    fontSize: 14.5,
    fontWeight: "500",
    lineHeight: 21,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  rowNote: { fontSize: 12.5, lineHeight: 18 },
  tone_bad: { color: color.danger },
  tone_good: { color: color.paid },
  tone_plain: { color: color.muted },
  tone_wait: { color: color.waiting },
  skeleton: { backgroundColor: color.skeleton },
  hero: {
    gap: space.sm,
    padding: space.xl,
    borderRadius: 16,
    backgroundColor: color.primaryDeep,
  },
  tileWrap: { flex: 1, maxWidth: 108 },
  tile: { alignItems: "center", gap: space.sm },
  tileMark: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: color.edge,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
  tileStrong: { borderColor: color.primary, backgroundColor: color.primary },
  tileLabel: { fontSize: font.small, color: color.text },
  product: {
    flexDirection: "row",
    alignItems: "stretch",
    minHeight: 60,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  productIn: { borderColor: color.primary, backgroundColor: color.primarySoft },
  productMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
  },
  productPrice: {
    flexShrink: 0,
    fontSize: 15.5,
    fontWeight: "600",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  productCount: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingRight: space.md,
  },
  countButton: {
    width: touch,
    height: touch,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: {
    minWidth: 24,
    textAlign: "center",
    fontSize: font.section,
    fontWeight: "700",
    color: color.text,
  },
  sellTile: {
    flex: 1,
    overflow: "hidden",
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  sellTileIn: {
    borderColor: color.primary,
    backgroundColor: color.primaryFaint,
  },
  sellMark: {
    width: "100%",
    aspectRatio: 4 / 3,
    alignItems: "center",
    justifyContent: "center",
  },
  sellPicture: {
    width: "100%",
    aspectRatio: 4 / 3,
    backgroundColor: color.quiet,
  },
  sellLetters: { fontSize: 26, fontWeight: "600" },
  sellWords: { flex: 1, gap: 2, padding: 10 },
  // Room for two lines whatever the name, so the prices line up.
  sellName: {
    minHeight: 38,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "500",
    color: color.text,
  },
  sellPrice: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  sellLeft: { fontSize: 12, lineHeight: 16, color: color.muted },
  sellLook: {
    position: "absolute",
    top: 8,
    left: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
  },
  sellCount: {
    position: "absolute",
    top: 8,
    right: 8,
    minWidth: 26,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.strong,
  },
  sellCountText: { fontSize: 13, fontWeight: "700", color: color.onStrong },
  sellLess: {
    position: "absolute",
    top: 8,
    right: 38,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: color.edge,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
  negative: { color: color.danger, fontWeight: "600" },
  text: { fontSize: font.body, lineHeight: 22, color: color.text },
  mutedText: { fontSize: 14, lineHeight: 21, color: color.muted },
  centred: { textAlign: "center" },
  emptyMark: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.quiet,
  },
  empty: {
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.xxl,
    paddingHorizontal: space.xl,
  },
  loadingMark: { alignItems: "center", justifyContent: "center" },
});
