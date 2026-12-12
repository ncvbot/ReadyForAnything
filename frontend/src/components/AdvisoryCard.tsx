"use client";

import type { Advisory } from "@/lib/contract";
import { formatAgo, formatMiles, formatTime, formatWhen } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { HazardIcon, Icon } from "./icons";
import s from "./AdvisoryCard.module.css";

const DEF: Record<Advisory["definition_tier"], Key> = {
  advisory: "defAdvisory",
  watch: "defWatch",
  warning: "defWarning",
  reported: "defReported",
};

type Props = {
  a: Advisory;
  /** Expanded. On the results list this follows the map selection. */
  open?: boolean;
  /** Makes the header a toggle. Without it the card is always open (map detail card). */
  onToggle?: (id: string) => void;
};

/*
 * One advisory as a list row: icon, title, one line of meta. Opening it shows
 * the plain-language summary and the source (every advisory links to where it
 * came from, PRD §9.1).
 */
export function AdvisoryCard({ a, open, onToggle }: Props) {
  const { t, lang } = useI18n();
  const reported = a.verification === "reported";
  const kind = reported ? "reported" : a.severity === "take_action" ? "warn" : "heads";
  const label = reported ? t("reported") : a.severity === "take_action" ? t("officialWarning") : t("goodToKnow");
  const src = a.sources[0];
  const where = [a.location_label, a.distance_miles && a.relation !== "on_route" ? t("milesAway", { d: formatMiles(a.distance_miles, lang) }) : null]
    .filter(Boolean)
    .join(" · ");
  const markerLabel = a.relation === "on_route" && a.route_order ? t("stop", { n: a.route_order }) : a.relation === "near_route" ? t("inArea") : null;
  const bodyId = `adv-body-${a.id}`;

  const head = (
    <>
      {a.relation === "on_route" && a.route_order ? (
        <span className={s.num} aria-hidden="true">{a.route_order}</span>
      ) : null}
      <span className={`${s.tile} ${s[kind]}`}>
        <HazardIcon type={a.type} size={24} />
      </span>
      <span className={s.titles}>
        <span className={s.title}>
          {markerLabel ? <span className="sr-only">{markerLabel}: </span> : null}
          {a.title}
        </span>
        <span className={s.meta}>
          <span className={`${s.sev} ${s["sev_" + kind]}`}>{label}</span>
          <span aria-hidden="true"> · </span>
          {formatWhen(a, lang, t)}
        </span>
      </span>
    </>
  );

  return (
    <article id={`adv-${a.id}`} className={`${s.row} ${open ? s.open : ""}`}>
      {onToggle ? (
        <h3 className={s.h}>
          <button className={s.head} aria-expanded={!!open} aria-controls={bodyId} onClick={() => onToggle(a.id)}>
            {head}
            <Icon name="chevronDown" size={20} stroke={2.4} className={s.chev} />
          </button>
        </h3>
      ) : (
        <h3 className={`${s.h} ${s.head} ${s.static}`}>{head}</h3>
      )}

      {open ? (
        <div id={bodyId} className={`rise ${s.body}`}>
          <p className={s.summary}>{a.summary}</p>
          {a.translated ? <p className={s.note}>{t("translated")}</p> : null}
          {where ? (
            <p className={s.where}>
              <Icon name="pin" size={18} stroke={2} />
              {where}
            </p>
          ) : null}
          <p className={s.note}>{t(DEF[a.definition_tier])}</p>

          <div className={s.source}>
            <div className={s.sourceLine}>
              <Icon name={reported ? "reported" : "seal"} size={18} stroke={2.2} style={{ color: reported ? "var(--muted)" : "var(--accent)" }} />
              <span>
                <strong>{src.name}</strong>
                <span className={s.sourceSub}>
                  {reported ? t("reported") : t("official")}
                  {a.issued_at && !reported ? ` · ${t("issued", { time: formatTime(a.issued_at, lang) })}` : ""} · {t("checkedAgo", { ago: formatAgo(src.retrieved_at, lang) })}
                </span>
              </span>
            </div>
            {a.source_excerpt ? (
              <details className={s.quote}>
                <summary>{t("sourceWords")}</summary>
                <blockquote lang="en">“{a.source_excerpt}”</blockquote>
              </details>
            ) : null}
            <a className={`press ${s.view}`} href={src.url} target="_blank" rel="noopener noreferrer">
              {t("viewSource")}
              <Icon name="external" size={18} stroke={2.2} />
              <span className="sr-only">: {a.title}, {src.name} {t("newTab")}</span>
            </a>
          </div>
        </div>
      ) : null}
    </article>
  );
}
