import { TextInput, TextInputProps, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Props = TextInputProps & {
  label?: string;
  hint?: string;
  error?: string;
};

export function Input({ label, hint, error, style, ...rest }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      {label ? (
        <AppText style={styles.label}>
          {label}
          {hint ? <AppText style={styles.hint}>{"  "}{hint}</AppText> : null}
        </AppText>
      ) : null}
      <TextInput
        {...rest}
        placeholderTextColor={colors.muted}
        style={[styles.input, !!error && styles.inputError, style]}
      />
      {error ? <AppText style={styles.errorText}>{error}</AppText> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: spacing.sm },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  hint: { fontSize: 13, fontWeight: "500", color: colors.muted },
  input: {
    minHeight: 56,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    fontSize: 17,
    color: colors.onSurface,
  },
  inputError: { borderColor: colors.error },
  errorText: { color: colors.error, fontSize: 13 },
}));
