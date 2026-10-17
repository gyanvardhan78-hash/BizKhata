import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";

import { PinPad } from "@/src/components/pin-pad";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { useI18n } from "@/src/i18n";
import { setPin } from "@/src/security/pin";
import { makeStyles, spacing } from "@/src/theme";

export default function PinSetup() {
  const styles = useStyles();
  const { t } = useI18n();
  const toast = useToast();
  const router = useRouter();
  const [first, setFirst] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [resetKey, setResetKey] = useState(0);

  const done = async (pin: string) => {
    if (first === null) { setFirst(pin); setMessage(""); setResetKey((k) => k + 1); return; }
    if (pin !== first) { setFirst(null); setMessage(t("lock.mismatch")); setResetKey((k) => k + 1); return; }
    await setPin(pin);
    toast.show(t("lock.set_ok"));
    router.back();
  };
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("lock.title")} showBack />
      <View style={styles.body}>
        <PinPad title={first === null ? t("lock.new") : t("lock.confirm")} message={message} resetKey={resetKey} onComplete={done} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  body: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
}));
