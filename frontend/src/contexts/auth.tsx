import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api, clearToken, loadToken, saveToken, setToken } from "@/src/api/client";
import { fbGoogle, fbSignOut } from "@/src/firebase/auth";
import { clearPin } from "@/src/security/pin";

export type User = {
  user_id: string;
  email: string;
  name?: string;
  picture?: string;
  role: "owner" | "customer";
  is_owner: boolean;
};

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

type SessionRes = { session_token: string; user: User };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Start-up: if a saved login exists, check it is still valid.
  useEffect(() => {
    api("/auth/config").catch(() => {}); // wakes a sleeping free server early
    (async () => {
      try {
        const token = await loadToken();
        if (token) {
          try {
            setUser(await api<User>("/auth/me"));
          } catch {
            await clearToken();
            setUser(null);
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // The one way in: Google (through Firebase). Firebase proves who the person is, our server opens the session.
  const signInWithGoogle = useCallback(async () => {
    const idToken = await fbGoogle();
    try {
      const res = await api<SessionRes>("/auth/firebase", { method: "POST", body: { id_token: idToken } });
      await saveToken(res.session_token);
      setUser(res.user);
    } catch (e) {
      await fbSignOut(); // leave Firebase clean so the next try starts fresh
      throw e;
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    await clearToken();
    setToken(null);
    await clearPin(); // the PIN belongs to this sign-in only
    await fbSignOut();
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, signInWithGoogle, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
