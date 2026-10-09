import { Linking, Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { whatsappLink } from "@/src/utils/whatsapp";
import { formatDate, formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function Alerts() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { data: profile } = useProfile();
  const { data } = useQuery({ queryKey: ["alerts"], queryFn: () => api<any>("/alerts") });

  const remind = (c: any) =>
    Linking.openURL(whatsappLink(c.phone, t("alerts.wa_msg", { name: c.name, shop: profile?.business?.name ?? "", amount: formatMoney(c.balance) })));
  const days = (n: number) => (n === 1 ? t("alerts.day_1") : t("alerts.days", { n }));

  const Section = ({ title, color, children }: { title: string; color: string; children: React.ReactNode }) => (
    <View style={styles.card}>
      <View style={styles.titleRow}><View style={[styles.dot, { backgroundColor: color }]} /><AppText style={styles.title}>{title}</AppText></View>
      {children}
    </View>
  );
  const CustomerRow = ({ c }: { c: any }) => (
    <View style={styles.row}>
      <Pressable style={{ flex: 1 }} onPress={() => router.push(`/customer-ledger?id=${c.customer_id}`)}>
        <AppText style={styles.name}>{c.name}</AppText>
        <AppText style={styles.sub}>{t("alerts.pending_since", { n: c.oldest_days ?? 0 })}{c.remind_on ? ` · ${formatDate(c.remind_on)}` : ""}</AppText>
      </Pressable>
      <AppText style={[styles.amount, { color: colors.error }]}>{formatMoney(c.balance)}</AppText>
      {c.phone ? (
        <Pressable onPress={() => remind(c)} style={styles.waBtn} hitSlop={6} testID={`alert-wa-${c.customer_id}`}>
          <Icon name="logo-whatsapp" size={22} color="#16A34A" />
        </Pressable>
      ) : null}
    </View>
  );
  const ProductRow = ({ p, sub }: { p: any; sub: string }) => (
    <Pressable style={styles.row} onPress={() => router.push("/(tabs)/stock")}>
      <View style={{ flex: 1 }}><AppText style={styles.name}>{p.name}</AppText><AppText style={styles.sub}>{sub}</AppText></View>
    </Pressable>
  );

  const total = data?.count ?? 0;
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("alerts.title")} showBack />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {data && total === 0 && !(data.supplier_payable > 0) ? <AppText style={styles.none}>{t("alerts.none")}</AppText> : null}
        {data?.udhaar_overdue.length ? (
          <Section title={`${t("alerts.overdue")} (${days(data.overdue_days)}+)`} color={colors.error}>
            {data.udhaar_overdue.map((c: any) => <CustomerRow key={c.customer_id} c={c} />)}
          </Section>
        ) : null}
        {data?.reminders_due.length ? (
          <Section title={t("alerts.reminders")} color={colors.warning}>
            {data.reminders_due.map((c: any) => <CustomerRow key={c.customer_id} c={c} />)}
          </Section>
        ) : null}
        {data?.low_stock.length ? (
          <Section title={t("alerts.low_stock")} color={colors.warning}>
            {data.low_stock.map((p: any) => <ProductRow key={p.id} p={p} sub={`${t("alerts.only_left", { n: p.quantity })} ${p.unit ?? ""}`} />)}
          </Section>
        ) : null}
        {data?.expired.length ? (
          <Section title={t("alerts.expired")} color={colors.error}>
            {data.expired.map((p: any) => <ProductRow key={p.id} p={p} sub={t("alerts.expires_on", { date: formatDate(p.expiry_date) })} />)}
          </Section>
        ) : null}
        {data?.expiring.length ? (
          <Section title={t("alerts.expiring")} color={colors.warning}>
            {data.expiring.map((p: any) => <ProductRow key={p.id} p={p} sub={t("alerts.expires_on", { date: formatDate(p.expiry_date) })} />)}
          </Section>
        ) : null}
        {data?.budget_alerts?.length ? (
          <Pressable style={styles.card} onPress={() => router.push("/budget")} testID="alerts-budget">
            <View style={styles.titleRow}><View style={[styles.dot, { backgroundColor: colors.warning }]} /><AppText style={styles.title}>{t("budget.title")}</AppText></View>
            {data.budget_alerts.map((b: any) => (
              <View key={b.category} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <AppText style={styles.name}>{b.category === "__total__" ? t("budget.total_limit") : (t(`categories.${b.category}`) === `categories.${b.category}` ? b.category : t(`categories.${b.category}`))}</AppText>
                  <AppText style={styles.sub}>{b.status === "over" ? t("budget.alert_over") : t("budget.alert_near", { percent: Math.round(b.percent) })}</AppText>
                </View>
                <AppText style={[styles.amount, { color: b.status === "over" ? colors.error : colors.warning }]}>{formatMoney(b.spent)} / {formatMoney(b.limit)}</AppText>
              </View>
            ))}
          </Pressable>
        ) : null}
        {data?.supplier_payable > 0 ? (
          <Pressable style={styles.card} onPress={() => router.push("/suppliers")}>
            <View style={styles.titleRow}><View style={[styles.dot, { backgroundColor: colors.brandPrimary }]} /><AppText style={styles.title}>{t("alerts.supplier")}</AppText></View>
            <AppText style={[styles.amount, { color: colors.onSurface }]}>{formatMoney(data.supplier_payable)}</AppText>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  none: { textAlign: "center", color: colors.muted, marginTop: spacing["3xl"], fontSize: 16 },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  name: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  amount: { fontSize: 16, fontWeight: "800" },
  waBtn: { padding: spacing.sm },
}));
