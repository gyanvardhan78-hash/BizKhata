import { Pressable, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { makeStyles, radius, spacing } from "@/src/theme";

type Props = {
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
};

// In-place "Are you sure?" bar. It needs no pop-up window, so it works on every phone.
export function ConfirmBar({ text, confirmLabel, cancelLabel, onConfirm, onCancel, testID }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.bar} testID={testID}>
      <AppText style={styles.text}>{text}</AppText>
      <View style={styles.actions}>
        <Pressable style={styles.cancel} onPress={onCancel} testID={testID ? `${testID}-cancel` : undefined}>
          <AppText style={styles.cancelText}>{cancelLabel}</AppText>
        </Pressable>
        <Pressable style={styles.confirm} onPress={onConfirm} testID={testID ? `${testID}-ok` : undefined}>
          <AppText style={styles.confirmText}>{confirmLabel}</AppText>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  bar: { gap: spacing.md, flex: 1 },
  text: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  actions: { flexDirection: "row", gap: spacing.md },
  cancel: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.md, alignItems: "center", borderWidth: 1, borderColor: colors.divider },
  cancelText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  confirm: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.md, alignItems: "center", backgroundColor: colors.error },
  confirmText: { fontSize: 15, fontWeight: "800", color: colors.onError },
}));
