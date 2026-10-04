import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { Input } from "@/src/components/ui/input";
import { Button } from "@/src/components/ui/button";
import { DATE_FILTERS, DateFilter } from "@/src/constants";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, spacing } from "@/src/theme";

type Props = {
  filter: DateFilter;
  from: string;
  to: string;
  onChange: (filter: DateFilter, from: string, to: string) => void;
};

export function DateFilterBar({ filter, from, to, onChange }: Props) {
  const styles = useStyles();
  const { t } = useI18n();
  const [cFrom, setCFrom] = useState(from);
  const [cTo, setCTo] = useState(to);

  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {DATE_FILTERS.map((f) => {
          const selected = f === filter;
          return (
            <Pressable
              key={f}
              testID={`date-filter-${f}`}
              onPress={() => onChange(f, cFrom, cTo)}
              style={[styles.chip, selected ? styles.chipSel : styles.chipIdle]}
            >
              <AppText style={[styles.chipText, selected ? styles.chipTextSel : styles.chipTextIdle]}>
                {t(`common.${f}`)}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
      {filter === "custom" ? (
        <View style={styles.custom}>
          <View style={styles.customRow}>
            <View style={{ flex: 1 }}>
              <Input label={t("common.from")} value={cFrom} onChangeText={setCFrom} placeholder="YYYY-MM-DD" testID="custom-from" />
            </View>
            <View style={{ flex: 1 }}>
              <Input label={t("common.to")} value={cTo} onChangeText={setCTo} placeholder="YYYY-MM-DD" testID="custom-to" />
            </View>
          </View>
          <Button label={t("common.apply")} small onPress={() => onChange("custom", cFrom, cTo)} testID="custom-apply" />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { paddingVertical: spacing.md, gap: spacing.md, backgroundColor: colors.surface },
  row: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  chip: {
    height: 40,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    flexShrink: 0,
  },
  chipIdle: { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
  chipSel: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { fontSize: 14, fontWeight: "700" },
  chipTextIdle: { color: colors.onSurface },
  chipTextSel: { color: colors.onBrandPrimary },
  custom: { paddingHorizontal: spacing.lg, gap: spacing.md },
  customRow: { flexDirection: "row", gap: spacing.md },
}));
