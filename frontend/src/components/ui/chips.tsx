import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { makeStyles, radius, spacing } from "@/src/theme";

export type ChipOption = { value: string; label: string };

type Props = {
  options: ChipOption[];
  value: string | null;
  onChange: (value: string) => void;
  wrap?: boolean;
  testIDPrefix?: string;
};

// Single-select chips. `wrap` lays them out in a flex-wrap grid (forms);
// otherwise a single horizontal scroller (filter/category rows).
export function Chips({ options, value, onChange, wrap, testIDPrefix }: Props) {
  const styles = useStyles();

  const items = options.map((opt) => {
    const selected = opt.value === value;
    return (
      <Pressable
        key={opt.value}
        testID={testIDPrefix ? `${testIDPrefix}-${opt.value}` : undefined}
        onPress={() => onChange(opt.value)}
        style={[styles.chip, selected ? styles.chipSelected : styles.chipIdle]}
      >
        <AppText style={[styles.chipText, selected ? styles.chipTextSelected : styles.chipTextIdle]}>
          {opt.label}
        </AppText>
      </Pressable>
    );
  });

  if (wrap) return <View style={styles.wrapRow}>{items}</View>;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.scrollRow}
    >
      {items}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  scrollRow: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  chip: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    flexShrink: 0,
  },
  chipIdle: { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
  chipSelected: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { fontSize: 15, fontWeight: "600" },
  chipTextIdle: { color: colors.onSurface },
  chipTextSelected: { color: colors.onBrandPrimary },
}));
