import { Text, TextProps } from "react-native";

import { useI18n } from "@/src/i18n";

// Text wrapper that applies the correct font family for the active language
// (Noto Sans for English, Noto Sans Devanagari for Hindi). Use everywhere
// instead of bare <Text>.
export function AppText({ style, children, ...rest }: TextProps) {
  const { fontFamily } = useI18n();
  return (
    <Text {...rest} style={[{ fontFamily }, style]}>
      {children}
    </Text>
  );
}
