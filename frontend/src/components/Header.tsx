"use client";

import type { Lang } from "@/lib/contract";
import { LANG_OPTIONS, useI18n } from "@/lib/i18n";
import { Icon, Logo } from "./icons";
import s from "./Header.module.css";

export function Header({ onBack, onHome }: { onBack?: () => void; onHome: () => void }) {
  const { t, lang, setLang } = useI18n();
  return (
    <>
      <header className={s.header}>
        <div className={s.inner}>
          {onBack ? (
            <button className={`press ${s.back}`} onClick={onBack}>
              <Icon name="back" size={24} stroke={2.4} />
              {t("back")}
            </button>
          ) : (
            <button className={s.brand} onClick={onHome}>
              <Logo />
              <span>{t("appName")}</span>
            </button>
          )}
          <label className={s.lang}>
            <span className="sr-only">{t("langLabel")}</span>
            <Icon name="globe" size={20} className={s.globe} />
            <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
              {LANG_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} lang={o.htmlLang}>
                  {o.label}
                </option>
              ))}
            </select>
            <Icon name="chevronDown" size={16} stroke={2.6} className={s.chev} />
          </label>
        </div>
      </header>
      <p className={s.demo}>{t("demo")}</p>
    </>
  );
}
