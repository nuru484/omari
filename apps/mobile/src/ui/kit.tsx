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
  Pencil,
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
} from "react-native";
import { RefreshControl, ScrollView } from "react-native-gesture-handler";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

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

/** Scrolls the field being typed in above the keyboard; fields call it on focus. */
const RevealContext = createContext<() => void>(() => undefined);

/**
 * A screen: the 56 px top bar, then the body. `onBack` puts a back chevron
 * before the title. `onRefresh` makes the body pull to refresh. `footer`
 * is a sticky bar that holds the primary action in thumb reach.
 */
export function Screen({
  children,
  footer,
  onBack,
  onRefresh,
  right,
  subtitle,
  title,
}: {
  children: ReactNode;
  footer?: ReactNode;
  onBack?: () => void;
  onRefresh?: () => Promise<void>;
  right?: ReactNode;
  subtitle?: string;
  title: string;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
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
    <SafeAreaView style={s.screen} edges={["top"]}>
      <View style={s.bar}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [s.back, pressed && s.pressed]}
          >
            <ChevronLeft size={24} color={color.text} />
          </Pressable>
        ) : null}
        <View style={s.barText}>
          <Text style={s.title} accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={s.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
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
              { paddingBottom: space.xxl + (footer ? 0 : insets.bottom) },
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
            <Enter style={s.arrives}>{children}</Enter>
          </ScrollView>
          {footer ? (
            <View
              style={[s.footer, { paddingBottom: space.md + insets.bottom }]}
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
  const disabled = disabledReason !== undefined;
  const filled = tone === "primary" || tone === "danger";
  const ink = tone === "danger" ? color.danger : color.primary;
  const fg = filled ? color.onPrimary : ink;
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
          pressed && s.pressed,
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
  label,
  onFocus,
  ...props
}: TextInputProps & {
  error?: string | undefined;
  help?: string;
  label: string;
}) {
  const reveal = useContext(RevealContext);
  const [focused, setFocused] = useState(false);
  const off = props.editable === false;
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={color.muted}
        {...props}
        style={[
          s.input,
          focused && s.inputFocused,
          error ? s.inputError : null,
          off && s.inputOff,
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

const BANNER = {
  info: { bg: color.primarySoft, fg: color.primary, icon: CircleAlert },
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
      <View style={s.group}>{children}</View>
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
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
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
        <View style={s.rowIcon}>
          <Icon size={22} color={color.primary} />
        </View>
        <Text style={s.tileLabel} numberOfLines={2}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** A settings-style row that goes somewhere. */
export function Row({
  detail,
  icon: Icon,
  onPress,
  title,
}: {
  detail?: string;
  icon?: LucideIcon;
  onPress: () => void;
  title: string;
}) {
  const press = usePress();
  const grouped = useContext(InGroup);
  return (
    <Animated.View
      style={grouped ? undefined : { transform: [{ scale: press.scale }] }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={({ pressed }) => [
          s.row,
          grouped && s.rowGrouped,
          pressed && s.rowPressed,
        ]}
      >
        {Icon ? (
          <View style={s.rowIcon}>
            <Icon size={22} color={color.primary} />
          </View>
        ) : null}
        <View style={s.rowText}>
          <Text style={s.rowTitle}>{title}</Text>
          {detail ? <Text style={s.help}>{detail}</Text> : null}
        </View>
        <ChevronRight size={20} color={color.muted} />
      </Pressable>
    </Animated.View>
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
            <Minus size={20} color={color.primary} />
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

/** A sale in a list: number and time, then the amount and where it stands. */
export function SaleRow({
  amount,
  children,
  number,
  onPress,
  time,
}: {
  amount: string;
  /** Its status badges. */
  children: ReactNode;
  number: string;
  /** Set when the sale opens something, such as a payment still waiting. */
  onPress?: (() => void) | undefined;
  time: string;
}) {
  const content = (
    <>
      <View style={s.saleTop}>
        <Text style={s.saleNumber}>{number}</Text>
        <Text style={s.moneyAmount}>{amount}</Text>
      </View>
      <View style={s.saleBottom}>
        <Text style={s.help}>{time}</Text>
        <View style={s.saleBadges}>{children}</View>
      </View>
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.sale, pressed && s.rowPressed]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={s.sale}>{content}</View>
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

/** One sentence and the list's main action: an empty list keeps its action. */
export function Empty({ action, text }: { action?: ReactNode; text: string }) {
  return (
    <View style={s.empty}>
      <Text style={[s.text, s.mutedText, s.centred]}>{text}</Text>
      {action}
    </View>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View
      style={[s.fill, s.loading]}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <Skeleton height={28} width="55%" />
      <Skeleton height={64} />
      <Skeleton height={64} />
      <Skeleton height={64} />
      <Text style={[s.text, s.mutedText]}>{label}</Text>
    </View>
  );
}

/**
 * The place of something that is coming, held at its size so nothing jumps
 * when it arrives. It breathes rather than spins.
 */
export function Skeleton({
  height,
  width = "100%",
}: {
  height: number;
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
    <Animated.View style={[s.skeleton, { height, opacity: breath, width }]} />
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  screen: { flex: 1, backgroundColor: color.bg },
  bar: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  barText: { flex: 1, minWidth: 0 },
  back: {
    width: touch,
    height: touch,
    marginLeft: -space.md,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: "display",
    fontSize: font.title,
    fontWeight: "700",
    lineHeight: 30,
    color: color.text,
  },
  arrives: { gap: space.lg },
  subtitle: { fontSize: font.small, color: color.muted },
  body: { padding: space.lg },
  // The bar that holds the main action floats over the page: the one
  // place with depth. Everything resting on the page stays flat.
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: color.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    shadowColor: color.text,
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 12,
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
  buttonSecondary: {
    backgroundColor: color.surface,
    borderColor: color.primary,
  },
  buttonRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttonText: { fontSize: font.body, fontWeight: "700" },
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
    borderWidth: 1,
    borderColor: color.muted,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    fontSize: font.body,
    color: color.text,
    backgroundColor: color.surface,
  },
  inputFocused: { borderColor: color.primary, borderWidth: 2 },
  inputError: { borderColor: color.danger, borderWidth: 2 },
  inputOff: { backgroundColor: color.bg, color: color.muted },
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
    borderWidth: 1,
    borderColor: color.line,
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
    borderWidth: 1,
    borderColor: color.line,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.control,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  skeleton: { borderRadius: radius.control, backgroundColor: color.line },
  group: {
    overflow: "hidden",
    backgroundColor: color.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
  },
  rowGrouped: {
    borderWidth: 0,
    borderRadius: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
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
    borderColor: "rgba(255,255,255,0.14)",
  },
  heroRingSmall: {
    position: "absolute",
    top: -40,
    right: -32,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  tileWrap: { flex: 1 },
  tile: {
    minHeight: 96,
    gap: space.sm,
    padding: space.md,
    backgroundColor: color.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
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
    borderWidth: 1,
    borderColor: color.line,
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
    color: color.primary,
  },
  negative: { color: color.danger, fontWeight: "600" },
  sale: {
    gap: space.xs,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: color.surface,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.line,
  },
  saleTop: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
  },
  saleBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  saleBadges: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  saleNumber: {
    fontFamily: "monospace",
    fontSize: font.body,
    color: color.text,
  },
  section: {
    fontFamily: "display",
    fontSize: font.section,
    fontWeight: "600",
    marginTop: space.sm,
    color: color.text,
  },
  text: { fontSize: font.body, lineHeight: 23, color: color.text },
  mutedText: { color: color.muted },
  centred: { textAlign: "center" },
  empty: { alignItems: "center", gap: space.lg, padding: space.xl },
  loading: {
    justifyContent: "center",
    gap: space.md,
    padding: space.lg,
    backgroundColor: color.bg,
  },
});
