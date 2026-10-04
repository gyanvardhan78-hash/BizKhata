import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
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
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const AUTH_BASE = "https://auth.emergentagent.com/";

function extractSessionId(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/[?#&]session_id=([^&#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const processed = useRef<Set<string>>(new Set());

  const processSessionId = useCallback(async (sessionId: string) => {
    if (!sessionId || processed.current.has(sessionId)) return;
    processed.current.add(sessionId);
    try {
      const res = await api<{ session_token: string; user: User }>("/auth/session", {
        method: "POST",
        body: { session_id: sessionId },
      });
      await saveToken(res.session_token);
      setUser(res.user);
    } catch (e) {
      console.error("[auth] session exchange failed", e);
    }
  }, []);

  // Bootstrap: on web process session_id in URL first; then check stored token.
  useEffect(() => {
    let urlSub: { remove: () => void } | null = null;
    (async () => {
      try {
        if (Platform.OS === "web") {
          const href = typeof window !== "undefined" ? window.location.href : "";
          const sid = extractSessionId(href);
          if (sid) {
            await processSessionId(sid);
            // Clean the URL after success
            if (typeof window !== "undefined") {
              const clean = window.location.origin + window.location.pathname;
              window.history.replaceState(window.history.state, "", clean);
            }
            setLoading(false);
            return;
          }
        } else {
          const initial = await Linking.getInitialURL();
          const sid = extractSessionId(initial);
          if (sid) await processSessionId(sid);
          urlSub = Linking.addEventListener("url", ({ url }) => {
            const s = extractSessionId(url);
            if (s) processSessionId(s);
          });
        }

        const token = await loadToken();
        if (token) {
          try {
            const me = await api<User>("/auth/me");
            setUser(me);
          } catch {
            await clearToken();
            setUser(null);
          }
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      urlSub?.remove();
    };
  }, [processSessionId]);

  const signIn = useCallback(async () => {
    const redirectUrl =
      Platform.OS === "web"
        ? (typeof window !== "undefined" ? window.location.origin + "/" : "/")
        : Linking.createURL("");
    const authUrl = `${AUTH_BASE}?redirect=${encodeURIComponent(redirectUrl)}`;

    if (Platform.OS === "web") {
      if (typeof window !== "undefined") window.location.href = authUrl;
      return;
    }

    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
    let url: string | null = null;
    if (result.type === "success" && result.url) {
      url = result.url;
    }
    let sid = extractSessionId(url);
    if (!sid) {
      const initial = await Linking.getInitialURL();
      sid = extractSessionId(initial);
    }
    if (sid) await processSessionId(sid);
  }, [processSessionId]);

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
    <AuthContext.Provider value={{ user, loading, signIn, signOut }}>{children}</AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
