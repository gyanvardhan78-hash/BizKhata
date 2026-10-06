import { useRef, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Input } from "@/src/components/ui/input";
import { Button } from "@/src/components/ui/button";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, spacing } from "@/src/theme";

export type ScanResult = { ok: boolean; text: string; code?: string } | void;

type Props = {
  visible: boolean;
  onClose: () => void;
  // Called with the scanned number. Return a message to show on screen (green if ok, red if not).
  onCode: (code: string) => ScanResult;
  // Keep the camera open after each scan (used while billing). Off = close after one scan.
  continuous?: boolean;
  // Shown as a button when a code is not recognised (e.g. "Add this product").
  onUnknown?: (code: string) => void;
  footer?: string;
};

const TYPES = ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "code93", "itf14", "qr"] as const;

export function BarcodeScannerModal({ visible, onClose, onCode, continuous, onUnknown, footer }: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();
  const [result, setResult] = useState<{ ok: boolean; text: string; code?: string } | null>(null);
  const [manual, setManual] = useState("");
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const handle = (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    // the camera reports the same barcode many times a second: ignore repeats for 2 seconds
    if (last.current.code === code && now - last.current.at < 2000) return;
    last.current = { code, at: now };
    const r = onCode(code);
    if (r) setResult({ ...r, code });
    if (!continuous) onClose();
  };

  const granted = permission?.granted;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {granted ? (
          <CameraView
            style={StyleSheetFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: [...TYPES] }}
            onBarcodeScanned={(e) => handle(e.data)}
          />
        ) : (
          <View style={styles.permBox}>
            <Icon name="camera-outline" size={48} color="#FFFFFF" />
            <AppText style={styles.permText}>{t("scan.need_permission")}</AppText>
            <Button label={t("scan.allow")} onPress={() => requestPermission()} testID="scan-allow" />
          </View>
        )}

        <View style={[styles.top, { paddingTop: insets.top + spacing.md }]}>
          <AppText style={styles.title}>{t("scan.title")}</AppText>
          <Pressable onPress={onClose} style={styles.doneBtn} testID="scan-close">
            <AppText style={styles.doneText}>{t("scan.done")}</AppText>
          </Pressable>
        </View>

        {granted ? (
          <View style={styles.frameWrap} pointerEvents="none">
            <View style={styles.frame} />
            <AppText style={styles.hint}>{footer ?? t("scan.point")}</AppText>
          </View>
        ) : null}

        <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.md }]}>
          {result ? (
            <View style={[styles.result, { backgroundColor: result.ok ? "#16A34A" : "#DC2626" }]} testID="scan-result">
              <AppText style={styles.resultText}>{result.text}</AppText>
              {!result.ok && result.code && onUnknown ? (
                <Pressable onPress={() => { const c = result.code!; onClose(); onUnknown(c); }} style={styles.resultBtn} testID="scan-add-unknown">
                  <AppText style={styles.resultBtnText}>{t("scan.add_product")}</AppText>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <View style={styles.manualRow}>
            <View style={{ flex: 1 }}>
              <Input value={manual} onChangeText={setManual} placeholder={t("scan.manual")} keyboardType="default" autoCapitalize="none" testID="scan-manual" />
            </View>
            <Button label={t("scan.manual_add")} small onPress={() => { handle(manual); setManual(""); }} disabled={!manual.trim()} testID="scan-manual-add" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const StyleSheetFill = { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 };

const useStyles = makeStyles(() => ({
  root: { flex: 1, backgroundColor: "#000000" },
  permBox: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg, padding: spacing.xl },
  permText: { color: "#FFFFFF", fontSize: 16, textAlign: "center" },
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "rgba(0,0,0,0.45)" },
  title: { color: "#FFFFFF", fontSize: 18, fontWeight: "800" },
  doneBtn: { backgroundColor: "#FFFFFF", paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, borderRadius: radius.pill },
  doneText: { color: "#0F172A", fontWeight: "800", fontSize: 15 },
  frameWrap: { ...StyleSheetFill, alignItems: "center", justifyContent: "center", gap: spacing.lg },
  frame: { width: "78%", aspectRatio: 1.6, borderWidth: 3, borderColor: "#FFFFFF", borderRadius: radius.lg },
  hint: { color: "#FFFFFF", fontSize: 15, fontWeight: "700", textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 4 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, padding: spacing.lg, gap: spacing.md, backgroundColor: "rgba(0,0,0,0.55)" },
  result: { borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm },
  resultText: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  resultBtn: { alignSelf: "flex-start", backgroundColor: "#FFFFFF", paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill },
  resultBtnText: { color: "#0F172A", fontWeight: "800" },
  manualRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
}));
