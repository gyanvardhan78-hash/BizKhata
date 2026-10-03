import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, spacing, useTheme } from "@/src/theme";

export function LanguageToggle({ onSurface }: { onSurface?: boolean }) {
  const { lang, setLang } = useI18n();
  const styles = useStyles();
  return (
    <Pressable
      testID="lang-toggle"
      onPress={() => setLang(lang === "en" ? "hi" : "en")}
      style={[styles.langPill, onSurface && styles.langPillOnSurface]}
    >
      <Icon name="language" size={16} color={onSurface ? "#FFFFFF" : undefined} />
      <AppText style={[styles.langText, onSurface && styles.langTextOnSurface]}>
        {lang === "en" ? "हिंदी" : "English"}
      </AppText>
    </Pressable>
  );
}

type HeaderProps = {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  right?: React.ReactNode;
  showLang?: boolean;
};

export function ScreenHeader({ title, subtitle, showBack, right, showLang }: HeaderProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.row}>
        {showBack ? (
          <Pressable onPress={() => router.back()} style={styles.backBtn} testID="header-back" hitSlop={8}>
            <Icon name="chevron-back" size={26} color={colors.onSurface} />
          </Pressable>
        ) : null}
        <View style={styles.titleWrap}>
          <AppText style={styles.title} numberOfLines={1}>
            {title}
          </AppText>
          {subtitle ? (
            <AppText style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </AppText>
          ) : null}
        </View>
        <View style={styles.rightWrap}>
          {showLang ? <LanguageToggle /> : null}
          {right}
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  header: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  backBtn: { marginLeft: -6 },
  titleWrap: { flex: 1 },
  title: { fontSize: 24, fontWeight: "800", color: colors.onSurface },
  subtitle: { fontSize: 14, color: colors.muted, marginTop: 2 },
  rightWrap: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  langPillOnSurface: { backgroundColor: "rgba(255,255,255,0.22)" },
  langText: { color: colors.brandPrimary, fontWeight: "700", fontSize: 14 },
  langTextOnSurface: { color: "#FFFFFF" },
}));
