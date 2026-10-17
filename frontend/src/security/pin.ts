import { storage } from "@/src/utils/storage";
import { sha256 } from "@/src/security/sha256";

// A convenience lock for the app on this phone (not a replacement for the phone's own screen lock).
const K_HASH = "dhanrakshak_pin_hash";
const K_SALT = "dhanrakshak_pin_salt";
const K_TRIES = "dhanrakshak_pin_tries";
export const PIN_LENGTH = 4;
export const MAX_TRIES = 5;

const randomSalt = () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

export async function hasPin(): Promise<boolean> {
  return !!(await storage.getItem(K_HASH, ""));
}

export async function setPin(pin: string): Promise<void> {
  const salt = randomSalt();
  await storage.setItem(K_SALT, salt);
  await storage.setItem(K_HASH, sha256(`${salt}:${pin}`));
  await storage.setItem(K_TRIES, 0);
}

export async function clearPin(): Promise<void> {
  await storage.removeItem(K_HASH);
  await storage.removeItem(K_SALT);
  await storage.removeItem(K_TRIES);
}

// Returns whether the PIN was right and how many tries are left before sign-out.
export async function verifyPin(pin: string): Promise<{ ok: boolean; left: number }> {
  const salt = String(await storage.getItem(K_SALT, ""));
  const hash = String(await storage.getItem(K_HASH, ""));
  const tries = Number(await storage.getItem(K_TRIES, 0));
  if (hash && sha256(`${salt}:${pin}`) === hash) {
    await storage.setItem(K_TRIES, 0);
    return { ok: true, left: MAX_TRIES };
  }
  await storage.setItem(K_TRIES, tries + 1);
  return { ok: false, left: Math.max(0, MAX_TRIES - tries - 1) };
}
