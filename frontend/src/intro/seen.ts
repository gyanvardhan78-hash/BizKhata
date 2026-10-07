import { useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";

const KEY = "dhanrakshak_intro_seen";
const listeners = new Set<() => void>();

// The intro plays once, for a person who is not logged in yet. This remembers that it has been shown.
export async function markIntroSeen(): Promise<void> {
  await storage.setItem(KEY, true);
  listeners.forEach((l) => l());
}

// null = still reading from the phone, true/false = known
export function useIntroSeen(): boolean | null {
  const [seen, setSeen] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () => storage.getItem(KEY, false).then((v) => alive && setSeen(!!v));
    read();
    listeners.add(read);
    return () => {
      alive = false;
      listeners.delete(read);
    };
  }, []);
  return seen;
}
