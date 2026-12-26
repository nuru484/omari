import { dotColour } from "@omari/core";
import {
  ChevronLeft,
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
  ShieldCheck,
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
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { StatusBar } from "expo-status-bar";

import { BrandLogo, BrandMark } from "./brand";
import { Text, TextInput } from "./text";
import { color, font, radius, raised, space, touch } from "./theme";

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
/** Inside the black bar, words and icons are gold or white. */
const InBar = createContext(false);

/** Scrolls the field being typed in above the keyboard; fields call it on focus. */
const RevealContext = createContext<() => void>(() => undefined);

/**
 * A screen: the 56 px top bar, then the body. `onBack` puts a back chevron
 * before the title. `onRefresh` makes the body pull to refresh. `footer`
 * is a sticky bar that holds the primary action in thumb reach.
 */
export function Screen({
  centred = false,
  children,
  footer,
  logo = false,
  onBack,
  onRefresh,
  right,
  subtitle,
  title,
}: {
  /**
   * For signing in and up: no black bar, only a way back, and under it the
   * logo, the title and a short form in the middle of the screen.
   */
  centred?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  /** The logo in place of the title, for a screen named after Omari itself. */
  logo?: boolean;
  onBack?: () => void;
  onRefresh?: () => Promise<void>;
  right?: ReactNode;
  subtitle?: string;
  title: string;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
  const tabbed = useContext(InTabs);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);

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

  return (
    <SafeAreaView style={[s.screen, centred && s.fill]} edges={["top"]}>
      {centred ? <StatusBar style="dark" /> : null}
      <View style={[s.bar, centred && s.barPlain]}>
        {tabbed ? (
          <BrandMark size={30} onDark />
        ) : onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [s.back, pressed && s.pressed]}
          >
            <ChevronLeft
              size={24}
              color={centred ? color.text : color.onDark}
            />
          </Pressable>
        ) : null}
        <View style={s.barText}>
          {centred ? null : logo ? (
            <BrandLogo height={30} onDark />
          ) : (
            <Text style={s.title} accessibilityRole="header" numberOfLines={2}>
              {title}
            </Text>
          )}
          {subtitle ? (
            <Text style={s.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <InBar.Provider value={true}>{right}</InBar.Provider>
      </View>
      <KeyboardAvoidingView behavior="padding" style={s.fill}>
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
              centred && s.bodyCentred,
              {
                paddingBottom:
                  space.xxl + (footer || tabbed ? 0 : insets.bottom),
              },
            ]}
            keyboardShouldPersistTaps="handled"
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
                  <BrandLogo height={44} />
                  <Text style={s.centredTitle} accessibilityRole="header">
                    {title}
                  </Text>
                </View>
              ) : null}
              <InScreen.Provider value={true}>{children}</InScreen.Provider>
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
    </SafeAreaView>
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
  const inBar = useContext(InBar);
  const disabled = disabledReason !== undefined;
  const filled = tone === "primary" || tone === "danger";
  const ink = tone === "danger" ? color.danger : color.primary;
  const fg = filled
    ? tone === "danger"
      ? color.onDark
      : color.onPrimary
    : inBar
      ? color.primary
      : tone === "secondary"
        ? color.text
        : color.link;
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
          filled && { backgroundColor: ink, borderColor: ink },
          tone === "secondary" && s.buttonSecondary,
          disabled && s.disabled,
          // Deeper gold under a thumb.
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
  offline: { bg: color.waitingSoft, fg: color.waiting, icon: CloudOff },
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
  return <View style={[s.card, style]}>{children}</View>;
}

const InGroup = createContext(false);

/**
 * Rows that belong together, in one surface with a hairline between them,
 * the way a phone's own settings are drawn. A stack of separate boxes says
 * nothing about what goes with what.
 */
export function Group({ children }: { children: ReactNode }) {
  return (
    <InGroup.Provider value={true}>
      <View style={s.group}>
        <View style={s.groupIn}>{children}</View>
      </View>
    </InGroup.Provider>
  );
}

/**
 * The one coloured surface on a screen: what matters most there, said
 * large. Two faint rings sit behind the words, so it is not a flat block.
 */
export function Hero({ children }: { children: ReactNode }) {
  return (
    <View style={s.hero}>
      <View style={s.heroRingLarge} />
      <View style={s.heroRingSmall} />
      {children}
    </View>
  );
}

/** One of a few things done many times a day: an icon, a word, a thumb-sized square. */
export function Tile({
  icon: Icon,
  label,
  onPress,
  tint,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  tint?: string;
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
        style={({ pressed }) => [s.tile, pressed && s.rowPressed]}
      >
        <View style={tint ? s.tileTint : s.rowIcon}>
          <Icon size={26} color={tint ?? color.link} />
        </View>
        <Text style={s.tileLabel} numberOfLines={2}>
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
  /** The icon's colour, where each row's stands for something of its own. */
  tint?: string;
  title: string;
}) {
  const grouped = useContext(InGroup);
  const row = (
    <Pressable
      {...(onPress ? { accessibilityRole: "button" as const, onPress } : {})}
      disabled={!onPress}
      style={({ pressed }) => [s.rowIn, pressed && s.rowPressed]}
    >
      {Icon ? (
        <View style={[tint ? s.rowTint : s.rowIcon, danger && s.rowIconDanger]}>
          <Icon
            size={tint ? 24 : 20}
            color={danger ? color.danger : (tint ?? color.link)}
          />
        </View>
      ) : dot ? (
        <View style={s.initials}>
          <Text style={s.initialsText}>{initials(title) || "#"}</Text>
        </View>
      ) : null}
      <View style={s.rowLine}>
        <View style={s.rowText}>
          <Text style={[s.rowTitle, danger && s.tone_bad]} numberOfLines={2}>
            {title}
          </Text>
          {detail ? <Text style={s.help}>{detail}</Text> : null}
        </View>
        {end || endNote ? (
          <View style={s.rowEnd}>
            {end ? <Text style={s.rowFigure}>{end}</Text> : null}
            {endNote ? (
              <Text style={[s.rowNote, s[`tone_${endTone}`]]}>{endNote}</Text>
            ) : null}
          </View>
        ) : onPress && !danger ? (
          <ChevronRight size={18} color="#B4AFA4" />
        ) : null}
      </View>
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${phone}`}
      onPress={onPress}
      style={({ pressed }) => [s.rowIn, pressed && s.rowPressed]}
    >
      <View style={s.initials}>
        <Text style={s.initialsText}>{initials(name) || "#"}</Text>
      </View>
      <View style={s.rowLine}>
        <View style={s.rowText}>
          <Text style={s.rowTitle} numberOfLines={1}>
            {name}
          </Text>
          <Text style={s.help}>{phone}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${name}`}
          hitSlop={8}
          onPress={onCall}
          style={({ pressed }) => [s.call, pressed && s.pressed]}
        >
          <Phone size={18} color={color.link} />
        </Pressable>
      </View>
    </Pressable>
  );
}

/** What a card of a list holds, over it: a letter, or a day. */
export function ListTitle({ children }: { children: string }) {
  return (
    <Text style={s.letter} accessibilityRole="header">
      {children}
    </Text>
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
 * What the counter taps to sell one: a square in the thing's own colour,
 * two letters large, its name and price on a dark foot. In the basket it
 * carries its count, and a way back.
 */
export function ProductTile({
  count,
  hue,
  name,
  onAdd,
  onRemove,
  price,
  width,
  warn = false,
}: {
  count: number;
  /** What the colour is fixed by: a category, or the name where it has none. */
  hue: string;
  name: string;
  onAdd: () => void;
  onRemove: () => void;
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
        style={[s.sellTile, { height: width, backgroundColor: dotColour(hue) }]}
      >
        <Text style={s.sellLetters}>{name.slice(0, 2)}</Text>
        <View style={s.sellFoot}>
          <Text style={s.sellName} numberOfLines={2}>
            {name}
          </Text>
          <Text style={s.sellPrice} numberOfLines={1}>
            {warn ? "Check stock" : price}
          </Text>
        </View>
      </Pressable>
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
            <Minus size={18} color={color.text} />
          </Pressable>
        </>
      ) : null}
    </Animated.View>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return (
    <Text style={s.section} accessibilityRole="header">
      {children}
    </Text>
  );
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
            style={[s.pill, on && s.pillOn]}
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
  const rows = (count: number) =>
    Array.from({ length: count }, (_, at) => (
      <View key={at} style={s.row}>
        <Skeleton height={40} width={40} round />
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
          {Array.from({ length: 12 }, (_, at) => (
            <Skeleton key={at} height={three} width={three} />
          ))}
        </View>
      </>
    );
  if (kind === "home")
    return (
      <>
        <Skeleton height={230} corner={radius.sheet} />
        <View style={s.outlineLine}>
          <Skeleton height={88} width={three} />
          <Skeleton height={88} width={three} />
          <Skeleton height={88} width={three} />
        </View>
        {rows(2)}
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
 * not change shape when it arrives. Alone it draws the black bar as well;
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
    <SafeAreaView edges={["top"]} style={s.screen}>
      <View style={s.bar}>
        {tabbed ? (
          <BrandMark size={30} onDark />
        ) : (
          <ChevronLeft size={24} color="rgba(255,255,255,0.4)" />
        )}
        <View style={s.barGhost} />
      </View>
      <View style={[s.fill, s.body]}>{outline}</View>
    </SafeAreaView>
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
  fill: { flex: 1, backgroundColor: color.bg },
  screen: { flex: 1, backgroundColor: color.primaryDeep },
  bar: {
    minHeight: 60,
    backgroundColor: color.primaryDeep,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  barPlain: { backgroundColor: color.bg },
  barText: { flex: 1, minWidth: 0 },
  back: {
    width: touch,
    height: touch,
    marginLeft: -space.md,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 19,
    fontWeight: "600",
    lineHeight: 25,
    color: color.onDark,
  },
  arrives: { gap: space.lg },
  subtitle: { fontSize: 13, color: "rgba(255,255,255,0.72)" },
  body: { padding: space.lg },
  barGhost: {
    width: 120,
    height: 16,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  outlineLine: { flexDirection: "row", gap: space.sm },
  outlineGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  outlineHead: {
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.lg,
  },
  outlinePair: { flexDirection: "row", justifyContent: "space-between" },
  pillsOut: { marginHorizontal: -space.lg },
  pills: { gap: space.sm, paddingHorizontal: space.lg },
  pill: {
    height: 36,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  pillOn: { borderColor: color.text, backgroundColor: color.text },
  pillText: { fontSize: font.small, fontWeight: "600", color: color.text },
  pillTextOn: { color: color.onDark },
  bodyCentred: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: space.xl,
  },
  centredHead: { alignItems: "center", gap: space.md, marginBottom: space.sm },
  centredTitle: { fontSize: font.title, fontWeight: "700", color: color.text },
  // The bar that holds the main action stays put under the page,
  // parted from it by a line.
  footer: {
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: color.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
  hidden: { opacity: 0 },
  button: {
    minHeight: 52,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
  },
  buttonPressed: {
    backgroundColor: color.primaryPressed,
    borderColor: color.primaryPressed,
  },
  buttonSecondary: {
    backgroundColor: color.surface,
    borderColor: color.muted,
  },
  buttonRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttonText: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0.3,
    textAlign: "center",
    textTransform: "uppercase",
  },
  spinner: { position: "absolute" },
  reason: {
    marginTop: space.xs,
    fontSize: font.small,
    color: color.muted,
    textAlign: "center",
  },
  field: { gap: 6 },
  fieldLabel: { fontSize: font.small, fontWeight: "600", color: color.text },
  input: {
    minHeight: 52,
    borderBottomWidth: 1.5,
    borderColor: color.muted,
    borderTopLeftRadius: radius.control,
    borderTopRightRadius: radius.control,
    paddingHorizontal: 14,
    fontSize: font.body,
    color: color.text,
    backgroundColor: color.surface,
  },
  inputWithRight: { paddingRight: touch + space.xs },
  inputRight: { position: "absolute", right: 0, top: 0, bottom: 0 },
  inputFocused: { borderColor: color.primary, borderBottomWidth: 2.5 },
  inputError: { borderColor: color.danger, borderBottomWidth: 2.5 },
  inputOff: { backgroundColor: color.bg, color: color.muted },
  person: { minHeight: 68 },
  initials: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  initialsText: { fontSize: 15, fontWeight: "700", color: color.link },
  personName: { fontSize: font.body, fontWeight: "600", color: color.text },
  personEnd: { alignItems: "flex-end" },
  call: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.bg,
  },
  letter: {
    marginBottom: -space.sm,
    marginLeft: space.xs,
    fontSize: 13,
    fontWeight: "700",
    color: color.muted,
  },
  boxes: { flexDirection: "row", gap: space.sm },
  box: {
    flex: 1,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  boxNext: { borderColor: color.primary, borderWidth: 2.5 },
  boxError: { borderColor: color.danger },
  boxDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: color.text,
  },
  boxText: { fontSize: font.title, fontWeight: "700", color: color.text },
  boxProblem: { fontSize: font.small, color: color.danger },
  boxInput: { ...StyleSheet.absoluteFill, opacity: 0.02 },
  fieldError: { flexDirection: "row", alignItems: "center", gap: 6 },
  fieldErrorText: { flex: 1, fontSize: font.small, color: color.danger },
  help: { fontSize: font.small, lineHeight: 20, color: color.muted },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: touch,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.control,
  },
  bannerText: {
    flex: 1,
    fontSize: font.small,
    lineHeight: 20,
    fontWeight: "600",
  },
  bannerAction: { minHeight: 32, justifyContent: "center" },
  bannerActionText: {
    fontSize: font.small,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeText: { fontSize: 13, fontWeight: "700" },
  moneyLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
    paddingVertical: space.xs,
  },
  moneyTotal: {
    borderTopWidth: 1,
    borderColor: color.line,
    marginTop: space.xs,
    paddingTop: space.md,
  },
  moneyLabel: { flex: 1, minWidth: 0, fontSize: font.body, color: color.text },
  moneyAmount: {
    flexShrink: 0,
    fontSize: font.body,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  moneyAmountTotal: { fontSize: font.section, fontWeight: "700" },
  strong: { fontWeight: "700" },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.card,
    ...raised,
    padding: space.lg,
    gap: space.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 64,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: color.surface,
    borderRadius: radius.card,
    ...raised,
  },
  tileTint: { height: 36, justifyContent: "center" },
  rowTint: {
    width: 32,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  dotLetter: { fontSize: font.body, fontWeight: "700", color: color.onDark },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.control,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  rowIconDanger: { backgroundColor: color.dangerSoft },
  skeleton: { backgroundColor: color.line },
  group: { backgroundColor: color.surface, borderRadius: 12, ...raised },
  // The last row's own line falls outside the card.
  groupIn: { overflow: "hidden", borderRadius: 12, marginBottom: -0.5 },
  rowIn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingLeft: space.lg,
    backgroundColor: color.surface,
  },
  // The line starts under the words, not under the mark.
  rowLine: {
    flex: 1,
    minWidth: 0,
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: 11,
    paddingRight: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#DCD7CB",
  },
  rowEnd: { flexShrink: 0, alignItems: "flex-end", gap: 1 },
  rowFigure: {
    fontSize: font.body,
    fontWeight: "700",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  rowNote: { fontSize: 13, fontWeight: "600" },
  tone_bad: { color: color.danger },
  tone_good: { color: color.paid },
  tone_plain: { color: color.muted },
  tone_wait: { color: color.waiting },
  hero: {
    overflow: "hidden",
    gap: space.sm,
    padding: space.xl,
    borderRadius: radius.sheet,
    backgroundColor: color.primaryDeep,
  },
  heroRingLarge: {
    position: "absolute",
    top: -96,
    right: -80,
    width: 256,
    height: 256,
    borderRadius: 128,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  heroRingSmall: {
    position: "absolute",
    top: -104,
    right: -92,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: "rgba(240,163,10,0.95)",
  },
  tileWrap: { flex: 1 },
  tile: {
    minHeight: 96,
    gap: space.sm,
    padding: space.md,
    backgroundColor: color.surface,
    borderRadius: radius.card,
    ...raised,
  },
  tileLabel: { fontSize: font.small, fontWeight: "700", color: color.text },
  rowPressed: { backgroundColor: color.primarySoft },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: font.body, fontWeight: "600", color: color.text },
  product: {
    flexDirection: "row",
    alignItems: "stretch",
    minHeight: 56,
    backgroundColor: color.surface,
    borderRadius: radius.control,
    ...raised,
  },
  productIn: { backgroundColor: color.primarySoft },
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
    fontSize: font.body,
    fontWeight: "700",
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
    color: color.link,
  },
  sellTile: {
    overflow: "hidden",
    borderRadius: radius.control,
    ...raised,
  },
  sellLetters: {
    flex: 1,
    paddingTop: space.md,
    textAlign: "center",
    fontSize: 32,
    lineHeight: 42,
    color: "rgba(255,255,255,0.9)",
  },
  sellFoot: {
    paddingHorizontal: 6,
    paddingVertical: 5,
    backgroundColor: "rgba(0,0,0,0.58)",
  },
  sellName: {
    textAlign: "center",
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: "600",
    color: color.onDark,
  },
  sellPrice: {
    textAlign: "center",
    fontSize: 12,
    lineHeight: 17,
    color: color.onDark,
    fontVariant: ["tabular-nums"],
  },
  sellCount: {
    position: "absolute",
    top: 6,
    right: 6,
    minWidth: 28,
    height: 28,
    paddingHorizontal: 6,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primary,
  },
  sellCountText: { fontSize: 14, fontWeight: "700", color: color.onPrimary },
  sellLess: {
    position: "absolute",
    top: 6,
    left: 6,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
  negative: { color: color.danger, fontWeight: "600" },
  saleBadges: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  section: {
    fontSize: font.section,
    fontWeight: "600",
    marginTop: space.sm,
    color: color.text,
  },
  text: { fontSize: font.body, lineHeight: 23, color: color.text },
  mutedText: { color: color.muted },
  centred: { textAlign: "center" },
  emptyMark: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E8E5DD",
  },
  empty: { alignItems: "center", gap: space.lg, padding: space.xl },
  loadingMark: { alignItems: "center", justifyContent: "center" },
});
