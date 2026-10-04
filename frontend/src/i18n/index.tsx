import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { storage } from "@/src/utils/storage";
import en from "./en.json";
import hi from "./hi.json";

export type Lang = "en" | "hi";
const RESOURCES: Record<Lang, any> = { en, hi };
const LANG_KEY = "bizkhata_lang";

type I18nContextValue = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  fontFamily: string;
  ready: boolean;
};

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

function resolve(obj: any, key: string): string | undefined {
  return key.split(".").reduce((acc, part) => (acc == null ? acc : acc[part]), obj);
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const saved = await storage.getItem<Lang>(LANG_KEY, "en");
      if (saved === "en" || saved === "hi") setLangState(saved);
      setReady(true);
    })();
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    storage.setItem(LANG_KEY, l);
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => {
      let str = resolve(RESOURCES[lang], key) ?? resolve(RESOURCES.en, key) ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
        }
      }
      return str;
    },
    [lang],
  );

  const fontFamily = lang === "hi" ? "NotoSansDevanagari" : "NotoSans";

  const value = useMemo(() => ({ lang, setLang, t, fontFamily, ready }), [lang, setLang, t, fontFamily, ready]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
