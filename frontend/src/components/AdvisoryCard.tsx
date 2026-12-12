"use client";

import { forwardRef } from "react";
import type { Advisory } from "@/lib/contract";
import { formatMiles, formatTime, formatWhen, formatAgo } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { HazardIcon, Icon, statusIcon } from "./icons";
import s from "./AdvisoryCard.module.css";

const DEF: Record<Advisory["definition_tier"], Key> = {
  advisory: "defAdvisory",
  watch: "defWatch",
  warning: "defWarning",
  reported: "defReported",
};

type Props = {
  a: Advisory;
  selected?: boolean;
  onSelect?: (id: string) => void;
};

export const AdvisoryCard = forwardRef<HTMLElement, Props>(function AdvisoryCard({ a, selected, onSelect }, ref) {
  const { t, lang } = useI18n();
  const reported = a.verification === "reported";
  const kind = reported ? "reported" : a.severity;
  const badge = reported ? t("reported") : a.severity === "take_action" ? t("officialWarning") : t("goodToKnow");
  const badgeClass = reported ? "badge-reported" : a.severity === "take_action" ? "badge-warn" : "badge-heads";
  const src = a.sources[0];
  const where = [a.location_label, a.relation === "at_location" && a.distance_miles ? t("milesAway", { d: formatMiles(a.distance_miles, lang) }) : null]
    .filter(Boolean)
    .join(". ");
  const markerLabel = a.relation === "on_route" && a.route_order ? t("stop", { n: a.route_order }) : a.relation === "near_route" ? t("inArea") : null;

  return (
    <article
      ref={ref}
      id={`adv-${a.id}`}
      className={[s.card, reported ? s.reported : "", a.severity === "take_action" && !reported ? s.warn : "", selected ? s.selected : ""].join(" ")}
      onClick={onSelect ? () => onSelect(a.id) : undefined}
    >
      <div className={s.head}>
        {a.relation === "on_route" && a.route_order ? (
          <span className={s.num}>
            <span aria-hidden="true">{a.route_order}</span>
          </span>
        ) : a.relation === "near_route" ? (
          <span className={s.ring} aria-hidden="true" />
        ) : null}
        <span className={s.tile}>
          <HazardIcon type={a.type} />
        </span>
        <div className={s.titles}>
          <span className={`badge ${badgeClass}`}>
            <Icon name={statusIcon(kind)} size={16} stroke={2.4} />
            {badge}
          </span>
          <h3 className={s.title}>
            {markerLabel ? <span className="sr-only">{markerLabel}: </span> : null}
            {a.title}
          </h3>
        </div>
      </div>

      <p className={s.summary}>{a.summary}</p>
      {a.translated ? <p className={s.note}>{t("translated")}</p> : null}

      <dl className={s.facts}>
        <dt>{t("when")}</dt>
        <dd>{formatWhen(a, lang, t)}</dd>
        {where ? (
          <>
            <dt>{t("where")}</dt>
            <dd>{where}</dd>
          </>
        ) : null}
      </dl>

      <p className={s.note}>{t(DEF[a.definition_tier])}</p>

      <div className={s.source}>
        {reported ? (
          <span className="badge badge-reported">
            <Icon name="reported" size={18} stroke={2.2} />
            {t("reported")}
          </span>
        ) : (
          <span className={s.official}>
            <Icon name="seal" size={18} stroke={2.2} />
            {t("official")}
          </span>
        )}
        <p className={s.sourceName}>
          <strong>{src.name}</strong>
          <br />
          {a.issued_at && !reported ? t("issued", { time: formatTime(a.issued_at, lang) }) + " " : ""}
          {t("checkedAgo", { ago: formatAgo(src.retrieved_at, lang) })}.
        </p>
        {a.source_excerpt ? (
          <figure className={s.quote}>
            <figcaption>{t("sourceWords")}</figcaption>
            <blockquote lang="en">“{a.source_excerpt}”</blockquote>
          </figure>
        ) : null}
        <a className={`btn btn-secondary press ${s.view}`} href={src.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
          {t("viewSource")}
          <Icon name="external" size={18} stroke={2.2} />
          <span className="sr-only">
            : {a.title}, {src.name} {t("newTab")}
          </span>
        </a>
      </div>
    </article>
  );
});
