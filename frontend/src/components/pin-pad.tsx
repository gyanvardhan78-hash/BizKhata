import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { PIN_LENGTH } from "@/src/security/pin";
import { makeStyles, radius, spacing } from "@/src/theme";

type Props = { title: string; message?: string; resetKey?: number; onComplete: (pin: string) => void };

// Number pad with 4 dots. Calls onComplete once all digits are typed. `resetKey` clears it (after a wrong PIN).
export function PinPad({ title, message, resetKey, onComplete }: Props) {
  const styles = useStyles();
  const [pin, setPin] = useState("");
  useEffect(() => setPin(""), [resetKey]);
  const press = (d: string) => {
    if (pin.length >= PIN_LENGTH) return;
    const next = pin + d;
    setPin(next);
    if (next.length === PIN_LENGTH) setTimeout(() => onComplete(next), 80);
  };
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];
  return (
    <View style={styles.wrap}>
      <AppText style={styles.title}>{title}</AppText>
      <View style={styles.dots}>
        {Array.from({ length: PIN_LENGTH }).map((_, i) => <View key={i} style={[styles.dot, i < pin.length && styles.dotOn]} />)}
      </View>
      <AppText style={styles.message}>{message ?? " "}</AppText>
      <View style={styles.grid}>
        {keys.map((k, i) =>
          k === "" ? <View key={i} style={styles.key} /> : (
            <Pressable key={i} style={styles.key} onPress={() => (k === "⌫" ? setPin(pin.slice(0, -1)) : press(k))} testID={`pin-key-${k === "⌫" ? "back" : k}`}>
              <AppText style={styles.keyText}>{k}</AppText>
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { alignItems: "center", gap: spacing.lg },
  title: { fontSize: 20, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  dots: { flexDirection: "row", gap: spacing.lg, marginVertical: spacing.sm },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.brandPrimary },
  dotOn: { backgroundColor: colors.brandPrimary },
  message: { fontSize: 14, color: colors.error, fontWeight: "700", minHeight: 20, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", width: 270, justifyContent: "center" },
  key: { width: 90, height: 72, alignItems: "center", justifyContent: "center" },
  keyText: { fontSize: 30, fontWeight: "700", color: colors.onSurface, borderRadius: radius.pill },
}));
