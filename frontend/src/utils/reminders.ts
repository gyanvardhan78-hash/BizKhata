import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

import { api } from "@/src/api/client";
import { storage } from "@/src/utils/storage";
import { formatMoney } from "@/src/utils/format";

type Tr = (key: string, params?: Record<string, string | number>) => string;

const K_ENABLED = "bizkhata_reminder_enabled";
const K_HOUR = "bizkhata_reminder_hour";
const CHANNEL = "daily-reminder";

export const REMINDER_HOURS = [8, 9, 12, 18, 21];

export type ReminderPrefs = { enabled: boolean; hour: number };

export async function loadReminderPrefs(): Promise<ReminderPrefs> {
  const enabled = await storage.getItem(K_ENABLED, false);
  const hour = await storage.getItem(K_HOUR, 9);
  return { enabled: !!enabled, hour: typeof hour === "number" ? hour : 9 };
}
export async function saveReminderPrefs(p: ReminderPrefs): Promise<void> {
  await storage.setItem(K_ENABLED, p.enabled);
  await storage.setItem(K_HOUR, p.hour);
}

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

// Asks Android/iOS for permission. Returns false if the user says no.
export async function askNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const res = await Notifications.requestPermissionsAsync();
  return !!res.granted;
}

type AlertsSummary = {
  udhaar_overdue: { balance: number }[];
  low_stock: unknown[];
  expiring: unknown[];
  expired: unknown[];
};

// One short sentence for the notification, built from the latest /alerts data.
export function reminderBody(a: AlertsSummary | undefined, t: Tr): string {
  const c = a?.udhaar_overdue?.length ?? 0;
  const amount = formatMoney((a?.udhaar_overdue ?? []).reduce((s, x) => s + x.balance, 0));
  const s = (a?.low_stock?.length ?? 0) + (a?.expiring?.length ?? 0) + (a?.expired?.length ?? 0);
  if (c > 0 && s > 0) return t("reminder.notif_body_both", { c, amount, s });
  if (c > 0) return t("reminder.notif_body_udhaar", { c, amount });
  if (s > 0) return t("reminder.notif_body_stock", { s });
  return t("reminder.notif_body_none");
}

// (Re)schedules the daily notification using the saved on/off + time.
// Android cannot change a notification's text while the app is closed, so the text is
// refreshed each time the app calls this (when it opens and when settings change).
export async function syncDailyReminder(a: AlertsSummary | undefined, t: Tr): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const { enabled, hour } = await loadReminderPrefs();
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!enabled) return;
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: "Daily reminder",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    await Notifications.scheduleNotificationAsync({
      content: { title: t("reminder.notif_title"), body: reminderBody(a, t) },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 0, channelId: CHANNEL },
    });
  } catch {
    // a reminder problem must never break the app
  }
}

export async function refreshReminderFromServer(t: Tr): Promise<void> {
  try {
    const a = await api<AlertsSummary>("/alerts");
    await syncDailyReminder(a, t);
  } catch {
    // offline: keep the existing schedule
  }
}
