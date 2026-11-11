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
  ActivityIndicator,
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
          <Text style={s.title} accessibilityRole="header" numberOfLines={1}>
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
            {children}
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
  return (
    <View style={style}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: disabled || busy, busy }}
        accessibilityHint={disabledReason}
        disabled={disabled || busy}
        onPress={onPress}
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
    </View>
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
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && s.rowPressed]}
    >
      {Icon ? <Icon size={24} color={color.primary} /> : null}
      <View style={s.rowText}>
        <Text style={s.rowTitle}>{title}</Text>
        {detail ? <Text style={s.help}>{detail}</Text> : null}
      </View>
      <ChevronRight size={20} color={color.muted} />
    </Pressable>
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
    <View style={[s.fill, s.loading]} accessibilityLabel={label}>
      <ActivityIndicator color={color.primary} size="large" />
      <Text style={[s.text, s.mutedText]}>{label}</Text>
    </View>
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
  title: { fontSize: font.title, fontWeight: "700", color: color.text },
  subtitle: { fontSize: font.small, color: color.muted },
  body: { padding: space.lg, gap: space.lg },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  hidden: { opacity: 0 },
  button: {
    minHeight: touch,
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
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.lg,
    gap: space.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 56,
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
    backgroundColor: color.surface,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.line,
  },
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
  section: { fontSize: font.section, fontWeight: "700", color: color.text },
  text: { fontSize: font.body, lineHeight: 23, color: color.text },
  mutedText: { color: color.muted },
  centred: { textAlign: "center" },
  empty: { alignItems: "center", gap: space.lg, padding: space.xl },
  loading: {
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    backgroundColor: color.bg,
  },
});
