import type { Advisory, Lang } from "./contract";
import { INTL_LOCALE, type Key } from "./i18n";

type T = (k: Key, vars?: Record<string, string | number>) => string;

export function formatTime(iso: string, lang: Lang) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(INTL_LOCALE[lang], {
    ...(sameDay ? {} : { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function formatAgo(iso: string, lang: Lang) {
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(INTL_LOCALE[lang], { numeric: "auto" });
  if (diffMin < 1) return rtf.format(0, "minute");
  if (diffMin < 60) return rtf.format(-diffMin, "minute");
  return rtf.format(-Math.round(diffMin / 60), "hour");
}

export function minutesSince(iso: string) {
  return (Date.now() - new Date(iso).getTime()) / 60_000;
}

export function formatMiles(n: number, lang: Lang) {
  return new Intl.NumberFormat(INTL_LOCALE[lang], { style: "unit", unit: "mile", unitDisplay: "long", maximumFractionDigits: 0 }).format(n);
}

export function formatWhen(a: Advisory, lang: Lang, t: T): string {
  if (a.definition_tier === "reported" && a.issued_at) return t("whenReported", { ago: formatAgo(a.issued_at, lang) });
  const now = Date.now();
  const start = a.starts_at ? new Date(a.starts_at).getTime() : null;
  if (start == null || start <= now) {
    return a.ends_at ? t("whenNowUntil", { end: formatTime(a.ends_at, lang) }) : t("whenNow");
  }
  return a.ends_at
    ? t("whenRange", { start: formatTime(a.starts_at!, lang), end: formatTime(a.ends_at, lang) })
    : t("whenStarts", { start: formatTime(a.starts_at!, lang) });
}

/** "2026-12-13T09:30" for <input type="datetime-local"> */
export function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
