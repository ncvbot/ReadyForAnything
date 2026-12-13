"use client";

import { useState } from "react";
import { INTL_LOCALE, useI18n, type Key } from "@/lib/i18n";
import { useTemplates, type Template } from "@/lib/templates";
import { Icon } from "./icons";
import s from "./Templates.module.css";

function formatClock(hhmm: string, locale: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(d);
}

/* One card per template: run it in one tap, or open it to change it. */
function TemplateCard(props: {
  tpl: Template;
  open: boolean;
  setOpen: (v: boolean) => void;
  onRun: (t: Template) => void;
  onDuplicate: (t: Template) => void;
  error: Key | null;
}) {
  const { t, lang } = useI18n();
  const { update, remove } = useTemplates();
  const { tpl, open } = props;
  const isTrip = !!tpl.from.trim();
  const title = tpl.name.trim() || (isTrip ? `${tpl.from} → ${tpl.to}` : tpl.to) || t("tplUntitled");
  const line = isTrip
    ? `${tpl.from} → ${tpl.to} · ${t("leavingStatus", { when: tpl.leaveAt ? formatClock(tpl.leaveAt, INTL_LOCALE[lang]) : t("now") })}`
    : tpl.to;
  const ready = !!tpl.to.trim();
  const f = (k: string) => `tpl-${tpl.id}-${k}`;

  return (
    <li className={`${s.card} ${open ? s.open : ""}`}>
      <div className={s.head}>
        <button type="button" className={s.toggle} aria-expanded={open} aria-controls={f("body")} onClick={() => props.setOpen(!open)}>
          <span className={s.kind} aria-hidden="true">
            <Icon name={isTrip ? "route" : "pin"} size={20} stroke={2.2} />
          </span>
          <span className={s.text}>
            <span className={s.name}>{title}</span>
            {line && line !== title ? <span className={s.line}>{line}</span> : null}
          </span>
          <Icon name="chevronDown" size={20} stroke={2.4} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 200ms var(--ease-out)" }} />
        </button>
        <button type="button" className={`press ${s.run}`} disabled={!ready} onClick={() => props.onRun(tpl)} aria-label={`${t("check")}: ${title}`}>
          {t("check")}
        </button>
      </div>
      {props.error ? (
        <p className={`field-error ${s.err}`} role="alert">
          <Icon name="alertCircle" size={20} stroke={2.2} />
          {t(props.error)}
        </p>
      ) : null}

      {open ? (
        <div id={f("body")} className={s.body}>
          <label className={s.field}>
            <span>{t("tplName")}</span>
            <input value={tpl.name} onChange={(e) => update(tpl.id, { name: e.target.value })} placeholder={t("tplNamePlaceholder")} autoComplete="off" />
          </label>
          <label className={s.field}>
            <span>{t("tplFrom")}</span>
            <input value={tpl.from} onChange={(e) => update(tpl.id, { from: e.target.value })} placeholder={t("tplFromPlaceholder")} autoComplete="off" />
          </label>
          <label className={s.field}>
            <span>{isTrip ? t("tripTo") : t("tplPlace")}</span>
            <input value={tpl.to} onChange={(e) => update(tpl.id, { to: e.target.value })} placeholder={t("helper")} autoComplete="off" />
          </label>
          {isTrip ? (
            <label className={s.field}>
              <span>{t("tplLeaveAt")}</span>
              <span className={s.timeRow}>
                <input type="time" value={tpl.leaveAt} onChange={(e) => update(tpl.id, { leaveAt: e.target.value })} />
                {tpl.leaveAt ? (
                  <button type="button" className={s.link} onClick={() => update(tpl.id, { leaveAt: "" })}>
                    {t("leaveNow")}
                  </button>
                ) : (
                  <span className={s.hint}>{t("tplLeaveNowHint")}</span>
                )}
              </span>
            </label>
          ) : null}
          <p className={s.hint}>{t("tplSavedHint")}</p>
          <div className={s.actions}>
            <button type="button" className={s.link} onClick={() => props.onDuplicate(tpl)}>
              <Icon name="copy" size={18} stroke={2.2} />
              {t("tplDuplicate")}
            </button>
            <button type="button" className={`${s.link} ${s.danger}`} onClick={() => remove(tpl.id)}>
              <Icon name="trash" size={18} stroke={2.2} />
              {t("tplDelete")}
            </button>
            <button type="button" className={`press ${s.done}`} onClick={() => props.setOpen(false)}>
              {t("tplDone")}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function Templates(props: { onRun: (t: Template) => void; runError: { id: string; key: Key } | null }) {
  const { t } = useI18n();
  const { list, add, duplicate } = useTemplates();
  const [openId, setOpenId] = useState<string | null>(null);

  const focusName = (id: string) => requestAnimationFrame(() => document.getElementById(`tpl-${id}-body`)?.querySelector("input")?.focus());

  return (
    <section className={s.wrap} aria-labelledby="tpl-h">
      <div className={s.top}>
        <h2 id="tpl-h" className={s.title}>{t("tplTitle")}</h2>
        <button
          type="button"
          className={`press ${s.add}`}
          onClick={() => {
            const id = add({ name: "", from: "", to: "", leaveAt: "" });
            setOpenId(id);
            focusName(id);
          }}
        >
          <Icon name="plus" size={18} stroke={2.4} />
          {t("tplNew")}
        </button>
      </div>
      {list.length ? (
        <ul className={s.list}>
          {list.map((tpl) => (
            <TemplateCard
              key={tpl.id}
              tpl={tpl}
              open={openId === tpl.id}
              setOpen={(v) => setOpenId(v ? tpl.id : null)}
              onRun={props.onRun}
              error={props.runError?.id === tpl.id ? props.runError.key : null}
              onDuplicate={(src) => {
                const id = duplicate(src.id, src.name ? t("tplCopyName", { name: src.name }) : "");
                if (id) {
                  setOpenId(id);
                  focusName(id);
                }
              }}
            />
          ))}
        </ul>
      ) : (
        <p className={s.empty}>{t("tplEmpty")}</p>
      )}
    </section>
  );
}
