import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { api } from "@/src/api/client";
import { profileKey } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { makeStyles, spacing, useTheme } from "@/src/theme";

// The payment page sends the customer back here (dhankichori://payment-result?id=...&status=paid).
export default function PaymentResult() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [state, setState] = useState<"checking" | "paid" | "pending">("checking");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!id) return setState("pending");
      for (let i = 0; i < 5; i++) {
        try {
          const res = await api<{ status: string }>(`/payments/${id}/status`);
          if (res.status === "paid") {
            await qc.invalidateQueries({ queryKey: profileKey });
            if (!cancelled) setState("paid");
            return;
          }
        } catch {
          break;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!cancelled) setState("pending");
    })();
    return () => { cancelled = true; };
  }, [id, qc]);

  const ok = state === "paid";
  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Icon name={ok ? "checkmark-circle" : state === "checking" ? "time-outline" : "alert-circle"} size={72} color={ok ? colors.success : colors.warning} />
      <AppText style={styles.text}>{state === "checking" ? t("plans.checking") : ok ? t("plans.success_short") : t("plans.pending")}</AppText>
      <Button label={ok ? t("plans.go_home") : t("plans.title")} onPress={() => router.replace(ok ? "/(tabs)" : "/plans")} testID="payment-result-continue" />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.xl },
  text: { fontSize: 18, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
}));
