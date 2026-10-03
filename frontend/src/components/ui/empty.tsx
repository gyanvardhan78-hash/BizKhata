import { View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Icon } from "@/src/components/ui/icon";
import { makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Props = {
  icon?: React.ComponentProps<typeof Icon>["name"];
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: React.ComponentProps<typeof Icon>["name"];
  testID?: string;
};

export function EmptyState({ icon = "file-tray-outline", title, subtitle, actionLabel, onAction, actionIcon, testID }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.wrap} testID={testID}>
      <View style={styles.iconCircle}>
        <Icon name={icon} size={44} color={colors.brandPrimary} />
      </View>
      <AppText style={styles.title}>{title}</AppText>
      {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} icon={actionIcon} onPress={onAction} style={styles.btn} testID="empty-action" />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.md },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 18, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  subtitle: { fontSize: 15, color: colors.muted, textAlign: "center", lineHeight: 21 },
  btn: { marginTop: spacing.sm, minWidth: 200 },
}));
