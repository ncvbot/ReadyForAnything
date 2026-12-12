"use client";

import { useI18n } from "@/lib/i18n";
import { Icon } from "./icons";
import s from "./SearchBar.module.css";

/*
 * One pill: leading icon (search, or back on results), the input, and the
 * submit button inside the same box (Google Maps style).
 */
export function SearchBar(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: (v: string) => void;
  placeholder?: string;
  onBack?: () => void;
  submitLabel?: string;
  invalid?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  size?: "lg" | "md";
}) {
  const { t } = useI18n();
  return (
    <form
      role="search"
      className={`${s.bar} ${props.size === "md" ? s.md : ""} ${props.invalid ? s.invalid : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(props.value);
      }}
      noValidate
    >
      {props.onBack ? (
        <button type="button" className={s.lead} onClick={props.onBack} aria-label={t("back")}>
          <Icon name="back" size={22} stroke={2.4} />
        </button>
      ) : (
        <span className={s.leadIcon}>
          <Icon name="search" size={22} stroke={2.2} />
        </span>
      )}
      <label htmlFor={props.id} className="sr-only">{props.label}</label>
      <input
        id={props.id}
        className={s.input}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
        autoComplete="off"
        enterKeyHint="search"
        autoFocus={props.autoFocus}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.describedBy}
      />
      {props.value ? (
        <button
          type="button"
          className={s.clear}
          aria-label={t("clearSearch")}
          onClick={() => {
            props.onChange("");
            document.getElementById(props.id)?.focus();
          }}
        >
          <Icon name="close" size={18} stroke={2.4} />
        </button>
      ) : null}
      <button type="submit" className={`press ${s.go}`}>{props.submitLabel ?? t("check")}</button>
    </form>
  );
}
