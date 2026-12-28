import { Money, type SaleRow } from "@omari/core";
import { type Href, router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";

import { todayLines } from "../lib/reports";
import { type ListedSale, merged } from "../lib/sale-list";
import {
  hideAmounts,
  manage,
  useAmountsHidden,
  useLocal,
} from "../lib/runtime";
import { listSales } from "../lib/sales";
import {
  Banknote,
  Eye,
  EyeOff,
  HandCoins,
  type LucideIcon,
  Smartphone,
} from "./icons";
import { Card, Group, ListTitle, Row, Skeleton } from "./kit";
import { useRemote } from "./manage";
import { Text } from "./text";
import { color, font, radius, space } from "./theme";

const COVERED = "\u2022\u2022\u2022\u2022";
/** An amount with its pesewas said smaller, as money is read. */
export function Amount({ children, size }: { children: string; size: number }) {
  const [whole = "", part] = children.split(".");
  return (
    <Text
      style={[s.amount, { fontSize: size, lineHeight: size * 1.25 }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
    >
      {whole}
      {part ? (
        <Text style={[s.amount, { fontSize: size * 0.62 }]}>{`.${part}`}</Text>
      ) : null}
    </Text>
  );
}

const MARKS: Record<string, LucideIcon> = {
  "Cash and transfers": Banknote,
  "Mobile money": Smartphone,
  "On credit": HandCoins,
};

/**
 * UI-SPEC item 223: the day on Home, for an owner or a manager: what was
 * sold, in the middle and large, with a way to cover it. It needs the
 * internet, and says so without it: selling never waits on it.
 */
export function useToday(businessId: string) {
  const today = new Date().toISOString().slice(0, 10);
  return useRemote(
    async () => {
      const day = { from: today, to: today };
      const [daily, stock, look] = await Promise.all([
        manage.report(businessId, "daily", day),
        manage.report(businessId, "stock", day),
        manage.report(businessId, "exceptions", {
          from: `${today.slice(0, 8)}01`,
          to: today,
        }),
      ]);
      return todayLines(daily, stock, look);
    },
    `${businessId}:${today}`,
    { keep: "today" },
  );
}
type Day = ReturnType<typeof useToday>;

export function DayTotal({ branch, day }: { branch?: string; day: Day }) {
  const hidden = useAmountsHidden();
  const total = day.data?.rows[0];
  const Icon = hidden ? EyeOff : Eye;
  return (
    <View style={s.total}>
      <View style={s.pill}>
        <Text style={s.pillText} numberOfLines={1}>
          {branch ? `Today's overview, ${branch}` : "Today's overview"}
        </Text>
      </View>
      {total ? (
        <>
          <View style={s.figure}>
            <Amount size={34}>{hidden ? COVERED : total[1]}</Amount>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                hidden ? "Show the amounts" : "Hide the amounts"
              }
              hitSlop={12}
              onPress={() => {
                void hideAmounts(!hidden);
              }}
              style={({ pressed }) => [s.eye, pressed && { opacity: 0.6 }]}
            >
              <Icon size={15} color={color.link} />
            </Pressable>
          </View>
          <Text style={s.quiet}>{total[0].replace("Sold today, ", "")}</Text>
        </>
      ) : day.problem ? (
        <Text style={s.quiet}>Needs the internet. Pull down to try again.</Text>
      ) : (
        <>
          <Skeleton height={40} width={190} />
          <Skeleton height={14} width={70} />
        </>
      )}
    </View>
  );
}

/** How the day was paid, a card for each way, side by side past the edge. */
export function DayCards({ day }: { day: Day }) {
  const hidden = useAmountsHidden();
  const cards = day.data?.rows.slice(1) ?? [];
  if (day.problem) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={s.cards}
      contentContainerStyle={s.cardsIn}
    >
      {day.data
        ? cards.map(([label, figure]) => {
            const Icon = MARKS[label] ?? Banknote;
            return (
              <View key={label} style={s.card}>
                <View style={s.cardMark}>
                  <Icon size={18} color={color.link} />
                </View>
                <Text style={s.cardLabel}>{label}</Text>
                <Amount size={19}>{hidden ? COVERED : figure}</Amount>
              </View>
            );
          })
        : [0, 1, 2].map((at) => (
            <Skeleton key={at} height={132} width={164} corner={radius.card} />
          ))}
    </ScrollView>
  );
}

/** What needs someone today, each opening the place it is dealt with. */
export function DayAttention({ day }: { day: Day }) {
  const go = day.data?.attention ?? [];
  if (go.length === 0) return null;
  return (
    <Card style={{ gap: 0, paddingVertical: 6 }}>
      <Group>
        {go.map((one) => (
          <Row
            key={one.text}
            title={one.text}
            onPress={() => {
              router.push(
                one.go === "stock" ? "/manage/stock?low=1" : "/manage/issues",
              );
            }}
          />
        ))}
      </Group>
    </Card>
  );
}

const saleHref = (sale: ListedSale): Href =>
  sale.open ? `/pay/${sale.id}` : `/sale/${sale.id}`;

/** The last few sales, and the way to all of them. */
export function RecentSales({ businessId }: { businessId: string }) {
  const hidden = useAmountsHidden();
  const phone = useLocal((db) => listSales(db, 5));
  const shop = useRemote(
    async () => (await manage.sales(businessId, {})).sales,
    businessId,
    { keep: "recent-sales" },
  );
  const none: SaleRow[] = [];
  const rows =
    phone === null ? [] : merged(phone, shop.data ?? none).slice(0, 5);
  if (rows.length === 0) return null;
  return (
    <>
      <ListTitle
        act={{
          label: "See all",
          onPress: () => {
            router.navigate("/sales");
          },
        }}
      >
        Recent sales
      </ListTitle>
      <Card style={{ gap: 0, paddingVertical: 6 }}>
        <Group>
          {rows.map((sale) => (
            <Row
              key={sale.id}
              dot
              title={sale.title}
              detail={sale.detail}
              end={hidden ? COVERED : Money.format(sale.total)}
              endNote={sale.status}
              endTone={sale.tone}
              onPress={() => {
                router.push(saleHref(sale));
              }}
            />
          ))}
        </Group>
      </Card>
    </>
  );
}

const s = StyleSheet.create({
  amount: {
    fontWeight: "700",
    letterSpacing: -0.6,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  total: { alignItems: "center", gap: space.sm, paddingTop: space.md },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
  },
  pillText: {
    fontSize: 11.5,
    letterSpacing: 0.6,
    color: color.caps,
    textTransform: "uppercase",
  },
  figure: { flexDirection: "row", alignItems: "center", gap: space.md },
  eye: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  quiet: { fontSize: font.small, color: color.muted },
  cards: { marginHorizontal: -space.lg },
  cardsIn: { gap: space.md, paddingHorizontal: space.lg },
  card: {
    width: 164,
    minHeight: 132,
    padding: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.raised,
  },
  cardMark: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  cardLabel: {
    flex: 1,
    marginTop: space.sm,
    fontSize: font.small,
    color: color.muted,
  },
});
