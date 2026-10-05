import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Alert, Modal, Platform, Pressable, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { makeStyles, radius, shadow1, spacing } from "@/src/theme";

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
};

type ConfirmContextValue = { confirm: (opts: ConfirmOptions) => Promise<boolean> };
const ConfirmContext = createContext<ConfirmContextValue | undefined>(undefined);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const styles = useStyles();

  const confirm = useCallback((o: ConfirmOptions) => {
    // On phones use the system dialog: it is reliable on every Android version.
    if (Platform.OS !== "web") {
      return new Promise<boolean>((resolve) => {
        Alert.alert(
          o.title,
          o.message,
          [
            { text: o.cancelLabel, style: "cancel", onPress: () => resolve(false) },
            { text: o.confirmLabel, style: o.danger ? "destructive" : "default", onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) }
        );
      });
    }
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOpts(null);
  };

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <Modal visible={!!opts} transparent animationType="fade" onRequestClose={() => close(false)}>
        <Pressable style={styles.backdrop} onPress={() => close(false)}>
          <Pressable style={styles.card} onPress={() => {}}>
            <AppText style={styles.title}>{opts?.title}</AppText>
            {opts?.message ? <AppText style={styles.message}>{opts.message}</AppText> : null}
            <View style={styles.actions}>
              <Button
                label={opts?.cancelLabel ?? "Cancel"}
                variant="ghost"
                onPress={() => close(false)}
                testID="confirm-cancel"
                style={styles.flex}
              />
              <Button
                label={opts?.confirmLabel ?? "OK"}
                variant={opts?.danger ? "danger" : "primary"}
                onPress={() => close(true)}
                testID="confirm-ok"
                style={styles.flex}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ConfirmContext.Provider>
  );
}

// Returns the confirm FUNCTION: const confirm = useConfirm(); const ok = await confirm({...});
// (It used to return an object, so every call crashed silently with "confirm is not a function".)
export function useConfirm(): ConfirmContextValue["confirm"] {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used within ConfirmProvider");
  return ctx.confirm;
}

const useStyles = makeStyles((colors) => ({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    width: "100%",
    maxWidth: 420,
    gap: spacing.md,
    ...shadow1,
  },
  title: { fontSize: 18, fontWeight: "700", color: colors.onSurfaceSecondary },
  message: { fontSize: 15, color: colors.muted, lineHeight: 21 },
  actions: { flexDirection: "row", gap: spacing.md, marginTop: spacing.sm },
  flex: { flex: 1 },
}));
