"use client";

import type { Lang } from "@/lib/contract";
import { LANG_OPTIONS, useI18n } from "@/lib/i18n";
import { Icon, Logo } from "./icons";
import s from "./Header.module.css";

export function Header({ onHome }: { onHome: () => void }) {
  const { t, lang, setLang } = useI18n();
  return (
    <header className={s.header}>
      <div className={s.inner}>
        <button className={s.brand} onClick={onHome}>
          <Logo size={30} />
          <span>{t("appName")}</span>
        </button>
        {process.env.NEXT_PUBLIC_TRIP_API_URL ? null : <p className={s.demo}>{t("demo")}</p>}
        <label className={s.lang} title={t("langLabel")}>
          <Icon name="globe" size={22} className={s.globe} />
          <select value={lang} aria-label={t("langLabel")} onChange={(e) => setLang(e.target.value as Lang)}>
            {LANG_OPTIONS.map((o) => (
              <option key={o.value} value={o.value} lang={o.htmlLang}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </header>
  );
}
