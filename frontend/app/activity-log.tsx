import { FlatList, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { ScreenHeader } from "@/src/components/ui/header";
import { api } from "@/src/api/client";
import { useGate } from "@/src/hooks/useGate";
import { useI18n } from "@/src/i18n";
import { formatDate, formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Row = { at: string; actor_name: string; role: string; action: string; amount?: number | null };

export default function ActivityLog() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { has } = useGate();
  const { data } = useQuery({ queryKey: ["activity"], queryFn: () => api<{ items: Row[] }>("/activity?limit=200"), enabled: has("activity_log") });
  const time = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const label = (a: string) => { const k = `activity.a_${a}`; const v = t(k); return v === k ? a : v; };

  if (!has("activity_log")) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("activity.title")} showBack />
        <View style={styles.center}>
          <Icon name="lock-closed" size={40} color={colors.warning} />
          <AppText style={styles.lead}>{t("activity.pro_only")}</AppText>
          <Button label={t("plans.view_plans")} onPress={() => router.push("/plans?need=activity_log")} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("activity.title")} showBack />
      <FlatList
        data={data?.items ?? []}
        keyExtractor={(r, i) => `${r.at}-${i}`}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 30 }]}
        ListHeaderComponent={<AppText style={styles.muted}>{t("activity.intro")}</AppText>}
        ListEmptyComponent={data ? <AppText style={styles.muted}>{t("activity.empty")}</AppText> : null}
        renderItem={({ item }) => (
          <View style={styles.row} testID="activity-row">
            <View style={{ flex: 1 }}>
              <AppText style={styles.text}><AppText style={styles.who}>{item.actor_name}</AppText> <AppText style={styles.muted}>({t(`staff.${item.role}`)})</AppText> {label(item.action)}</AppText>
              <AppText style={styles.muted}>{formatDate(item.at.slice(0, 10))} · {time(item.at)}</AppText>
            </View>
            {item.amount ? <AppText style={styles.amount}>{formatMoney(item.amount)}</AppText> : null}
          </View>
        )}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg, padding: spacing.xl },
  lead: { fontSize: 16, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  list: { padding: spacing.lg, gap: spacing.sm },
  muted: { fontSize: 12, color: colors.muted },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.md, ...shadow1 },
  text: { fontSize: 14, color: colors.onSurface },
  who: { fontWeight: "800" },
  amount: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
}));
