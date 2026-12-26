import { type ReactNode, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  useNativeGesture,
  usePanGesture,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { X } from "./icons";
import { Text } from "./text";
import { color, radius, space } from "./theme";

/** How much of the screen a long sheet takes at first, and at most. */
const HALF = 0.58;
const FULL = 0.92;
const SPRING = { damping: 32, mass: 0.9, stiffness: 320 };

/**
 * A drawer from the bottom of the screen. It follows the finger: pulled up
 * a long one opens to nearly the whole screen, and pulled or flicked down
 * it goes away, the page behind it clearing as it does. A tap outside or
 * the phone's own back closes it as well.
 */
export function Sheet({
  children,
  footer,
  onClose,
  open,
  title,
}: {
  children: ReactNode;
  /** Held under what scrolls. */
  footer?: ReactNode;
  onClose: () => void;
  open: boolean;
  title?: string;
}) {
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const still = useReducedMotion();
  // Kept drawn until it has gone down.
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  const [tall, setTall] = useState(false);
  const [whole, setWhole] = useState(false);

  // How far below its highest place the sheet sits.
  const y = useSharedValue(screen);
  const height = useSharedValue(0);
  const rest = useSharedValue(0);
  const from = useSharedValue(0);
  const scrolled = useSharedValue(0);

  const gone = () => {
    setDrawn(false);
    setWhole(false);
    height.set(0);
    y.set(screen);
  };
  const down = (then: () => void) => {
    y.set(
      withTiming(
        height.get() || screen,
        { duration: still ? 0 : 210, easing: Easing.in(Easing.quad) },
        () => {
          scheduleOnRN(then);
        },
      ),
    );
  };
  useEffect(() => {
    if (!open && drawn) down(gone);
    // Only when it is asked to open or close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const measured = (now: number) => {
    if (Math.abs(now - height.get()) < 1) return;
    const first = height.get() === 0;
    const long = now > screen * (HALF + 0.12);
    setTall(long);
    height.set(now);
    rest.set(long ? now - screen * HALF : 0);
    if (!first) {
      if (!long) y.set(withTiming(0, { duration: 120 }));
      return;
    }
    y.set(now);
    y.set(still ? rest.get() : withSpring(rest.get(), SPRING));
  };

  const native = useNativeGesture({});
  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onActivate: () => {
      from.set(y.get());
    },
    onDeactivate: (event) => {
      if (y.get() <= 0 && scrolled.get() > 0) return;
      const fast = event.velocityY;
      const past = y.get() - rest.get();
      if (fast > 900 || (past > height.get() * 0.22 && fast > -300)) {
        scheduleOnRN(onClose);
        return;
      }
      const up = rest.get() > 0 && (fast < -500 || y.get() < rest.get() * 0.6);
      scheduleOnRN(setWhole, up);
      y.set(
        withSpring(up ? 0 : rest.get(), {
          ...SPRING,
          velocity: fast,
        }),
      );
    },
    onUpdate: (event) => {
      // A list read part of the way down scrolls; the sheet stays.
      if (scrolled.get() > 0) {
        from.set(-event.translationY);
        return;
      }
      const to = from.get() + event.translationY;
      // Past its top it gives a little, and no more.
      y.set(to < 0 ? to * 0.15 : to);
    },
    simultaneousWith: native,
  });

  const onScroll = useAnimatedScrollHandler((event) => {
    scrolled.set(event.contentOffset.y);
  });
  const sheet = useAnimatedStyle(() => ({
    transform: [{ translateY: y.get() }],
  }));
  const dim = useAnimatedStyle(() => ({
    opacity: height.get()
      ? interpolate(y.get(), [rest.get(), height.get()], [1, 0], "clamp")
      : 0,
  }));

  if (!drawn) return null;
  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={s.root}>
        <Animated.View style={[s.dim, dim]} />
        <Pressable
          style={s.outside}
          accessibilityLabel="Dismiss"
          onPress={onClose}
        />
        <GestureDetector gesture={pan}>
          <Animated.View
            style={[s.sheet, { maxHeight: screen * FULL }, sheet]}
            accessibilityViewIsModal
            onLayout={(event) => {
              measured(event.nativeEvent.layout.height);
            }}
          >
            <View style={s.handle} />
            {title ? (
              <View style={s.head}>
                <Text style={s.title} accessibilityRole="header">
                  {title}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  hitSlop={12}
                  onPress={onClose}
                >
                  <X size={22} color={color.text} />
                </Pressable>
              </View>
            ) : null}
            <GestureDetector gesture={native}>
              <Animated.ScrollView
                style={s.scroll}
                scrollEnabled={!tall || whole}
                bounces={false}
                overScrollMode="never"
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={onScroll}
                contentContainerStyle={{
                  paddingBottom: footer ? space.md : space.lg + insets.bottom,
                }}
              >
                {children}
              </Animated.ScrollView>
            </GestureDetector>
            {footer ? (
              <View style={{ paddingBottom: space.lg + insets.bottom }}>
                {footer}
              </View>
            ) : null}
            {/* Shows only while it is pulled past its top. */}
            <View style={s.under} />
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  dim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(22, 28, 42, 0.76)",
  },
  outside: StyleSheet.absoluteFill,
  sheet: {
    paddingHorizontal: space.lg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: color.surface,
  },
  handle: {
    alignSelf: "center",
    width: 64,
    height: 4,
    marginTop: 14,
    marginBottom: space.xl,
    borderRadius: 2,
    backgroundColor: color.edge,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    marginBottom: space.md,
  },
  title: {
    flex: 1,
    fontSize: 21,
    fontWeight: "700",
    lineHeight: 28,
    letterSpacing: -0.3,
    color: color.text,
  },
  scroll: { flexGrow: 0 },
  under: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: -120,
    height: 120,
    backgroundColor: color.surface,
  },
});
