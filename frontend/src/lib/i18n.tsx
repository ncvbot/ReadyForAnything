"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Lang } from "./contract";
import en from "@/locales/en.json";
import es from "@/locales/es.json";
import vi from "@/locales/vi.json";
import zh from "@/locales/zh.json";
import ko from "@/locales/ko.json";

export type Key = keyof typeof en;
const DICTS: Record<Lang, Record<Key, string>> = { en, es, vi, zh, ko };

export const LANG_OPTIONS: { value: Lang; label: string; htmlLang: string }[] = [
  { value: "en", label: "English", htmlLang: "en" },
  { value: "es", label: "Español", htmlLang: "es" },
  { value: "vi", label: "Tiếng Việt", htmlLang: "vi" },
  { value: "zh", label: "中文", htmlLang: "zh-Hans" },
  { value: "ko", label: "한국어", htmlLang: "ko" },
];

/** Locale used for Intl formatting (dates, numbers). */
export const INTL_LOCALE: Record<Lang, string> = { en: "en-US", es: "es-US", vi: "vi-VN", zh: "zh-Hans-CN", ko: "ko-KR" };

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (k: Key, vars?: Record<string, string | number>) => string };
const I18nContext = createContext<Ctx | null>(null);

const STORAGE_KEY = "rfa-lang";

function detect(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as Lang | null;
    if (saved && saved in DICTS) return saved;
  } catch {}
  const nav = (typeof navigator !== "undefined" ? navigator.language : "en").toLowerCase();
  const code = nav.slice(0, 2) as Lang;
  return code in DICTS ? code : "en";
}

export function fill(s: string, vars?: Record<string, string | number>) {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)) : s;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    // Read the saved/browser language after mount so server and client HTML match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLangState(detect());
  }, []);

  useEffect(() => {
    document.documentElement.lang = LANG_OPTIONS.find((o) => o.value === lang)?.htmlLang ?? "en";
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {}
  }, []);

  const t = useCallback((k: Key, vars?: Record<string, string | number>) => fill(DICTS[lang][k] ?? DICTS.en[k] ?? k, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
