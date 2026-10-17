import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { PinPad } from "@/src/components/pin-pad";
import { useAuth } from "@/src/contexts/auth";
import { useI18n } from "@/src/i18n";
import { hasPin, verifyPin } from "@/src/security/pin";
import { makeStyles, spacing } from "@/src/theme";

const AWAY_MS = 30_000;

// Covers the app with a PIN screen when it is opened cold, or when you come back after 30 seconds away.
export function LockGate() {
  const styles = useStyles();
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const awaySince = useRef<number | null>(null);
  const checkedUser = useRef<string | null>(null);

  // first time we know who is signed in (cold start): lock if a PIN exists
  useEffect(() => {
    if (!user) { checkedUser.current = null; setLocked(false); return; }
    if (checkedUser.current === user.user_id) return;
    checkedUser.current = user.user_id;
    hasPin().then((has) => has && setLocked(true));
  }, [user]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "background" || state === "inactive") { if (awaySince.current === null) awaySince.current = Date.now(); return; }
      if (state === "active" && awaySince.current !== null) {
        const away = Date.now() - awaySince.current;
        awaySince.current = null;
        if (user && away > AWAY_MS && (await hasPin())) { setMessage(""); setLocked(true); }
      }
    });
    return () => sub.remove();
  }, [user]);

  const attempt = useCallback(async (pin: string) => {
    const res = await verifyPin(pin);
    if (res.ok) { setLocked(false); setMessage(""); return; }
    if (res.left <= 0) { setLocked(false); await signOut(); return; }
    setMessage(t("lock.wrong", { n: res.left }));
    setResetKey((k) => k + 1);
  }, [signOut, t]);

  if (!user || !locked) return null;
  return (
    <View style={styles.overlay} testID="lock-screen">
      <PinPad title={t("lock.enter")} message={message} resetKey={resetKey} onComplete={attempt} />
      <Pressable onPress={() => { setLocked(false); signOut(); }} style={{ marginTop: spacing.xl }} testID="lock-signout">
        <AppText style={styles.link}>{t("lock.forgot")}</AppText>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", padding: spacing.xl, zIndex: 999 },
  link: { color: colors.brandPrimary, fontWeight: "700", fontSize: 15 },
}));
