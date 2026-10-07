import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

import { api, clearToken, loadToken, saveToken, setToken } from "@/src/api/client";

WebBrowser.maybeCompleteAuthSession();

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
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithPhone: (phone: string, code: string) => Promise<void>;
  exchangeCode: (code: string) => Promise<boolean>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";

function queryParam(url: string, key: string): string | null {
  const m = url.match(new RegExp(`[?&]${key}=([^&#]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

type SessionRes = { session_token: string; user: User };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // A one-time code may arrive twice (browser result AND deep link). Exchange it only once.
  const inflight = useRef<Map<string, Promise<boolean>>>(new Map());
  const googleBusy = useRef(false);

  const applySession = useCallback(async (res: SessionRes) => {
    await saveToken(res.session_token);
    setUser(res.user);
  }, []);

  // Start-up: if a saved login exists, check it is still valid.
  useEffect(() => {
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

  const exchangeCode = useCallback(
    (code: string) => {
      const existing = inflight.current.get(code);
      if (existing) return existing;
      const p = (async () => {
        try {
          await applySession(await api<SessionRes>("/auth/exchange", { method: "POST", body: { code } }));
          return true;
        } catch {
          return false;
        }
      })();
      inflight.current.set(code, p);
      return p;
    },
    [applySession],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      await applySession(await api<SessionRes>("/auth/login", { method: "POST", body: { email: email.trim(), password } }));
    },
    [applySession],
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      await applySession(await api<SessionRes>("/auth/register", { method: "POST", body: { name: name.trim(), email: email.trim(), password } }));
    },
    [applySession],
  );

  const signInWithPhone = useCallback(
    async (phone: string, code: string) => {
      await applySession(await api<SessionRes>("/auth/phone/verify", { method: "POST", body: { phone, code: code.trim() } }));
    },
    [applySession],
  );

  // Google opens in the phone's secure browser. Our backend finishes the sign-in and sends the browser
  // back to the app with a one-time code (never the login token itself).
  const signInWithGoogle = useCallback(async () => {
    if (googleBusy.current) return;
    googleBusy.current = true;
    try {
      const redirect = Linking.createURL("auth-callback");
      const url = `${BACKEND}/api/auth/google/start?redirect=${encodeURIComponent(redirect)}`;
      const res = await WebBrowser.openAuthSessionAsync(url, redirect);
      if (res.type === "success" && res.url) {
        const code = queryParam(res.url, "code");
        if (code) {
          if (!(await exchangeCode(code))) throw new Error("exchange_failed");
        } else {
          throw new Error(queryParam(res.url, "error") ?? "cancelled");
        }
      }
      // type "dismiss"/"cancel": the user closed the browser; the auth-callback screen handles a late deep link
    } finally {
      googleBusy.current = false;
    }
  }, [exchangeCode]);

  const signOut = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    await clearToken();
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, signInWithEmail, registerWithEmail, signInWithGoogle, signInWithPhone, exchangeCode, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
