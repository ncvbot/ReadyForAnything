"use client";

import { useMemo, useState } from "react";
import { groundedOnly, type HazardType, type OverviewResponse } from "@/lib/contract";
import { formatAgo } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { AdvisoryCard } from "./AdvisoryCard";
import { HazardIcon, Icon } from "./icons";
import { MapView } from "./MapView";
import s from "./views.module.css";

export function LiveMap({ overview }: { overview: OverviewResponse | null }) {
  const { t, lang } = useI18n();
  const [hidden, setHidden] = useState<Set<HazardType>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);

  const all = useMemo(() => groundedOnly(overview?.advisories ?? []), [overview]);
  const visible = all.filter((a) => !hidden.has(a.type));
  const sel = visible.find((a) => a.id === selected) ?? null;

  if (!overview) {
    return (
      <main className={s.narrow}>
        <h1 id="page-h1" tabIndex={-1} className={s.h1}>{t("liveTitle")}</h1>
        <div className={`breathe ${s.skel}`} style={{ height: 340 }} />
      </main>
    );
  }

  return (
    <main className={`${s.results} ${s.noControls}`}>
      <div className={`${s.stack12} ${s.areaStatus}`}>
        <h1 id="page-h1" tabIndex={-1} className={s.h1}>{t("liveTitle")}</h1>
        <p>{t("overviewLine", { n: overview.total, region: overview.region_label })}</p>
        <p className={s.checked}>{t("checkedAgo", { ago: formatAgo(overview.checked_at, lang) })}</p>
        <div role="group" aria-label={t("filterLabel")} className={s.wrapRow}>
          {overview.by_type.map(({ type, count }) => {
            const on = !hidden.has(type);
            return (
              <button
                key={type}
                className="chip press"
                aria-pressed={on}
                onClick={() =>
                  setHidden((h) => {
                    const n = new Set(h);
                    if (on) n.add(type);
                    else n.delete(type);
                    return n;
                  })
                }
              >
                <HazardIcon type={type} size={20} />
                {t(`type_${type}` as Key)} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className={`${s.mapBox} ${s.mapTall} ${s.areaMap}`}>
        <MapView mode="live" lang={lang} label={t("mapLive")} advisories={visible} selectedId={selected} onSelect={setSelected} />
      </div>

      <div className={`${s.stack12} ${s.areaList}`}>
        {visible.length === 0 ? <p>{t("allOff")}</p> : null}
        {sel ? (
          <>
            <button className="btn btn-text" style={{ alignSelf: "flex-start" }} onClick={() => setSelected(null)}>
              <Icon name="close" size={20} />
              {t("close")}
            </button>
            <AdvisoryCard a={sel} selected />
          </>
        ) : visible.length ? (
          <p className="muted">{t("tapMarker")}</p>
        ) : null}
      </div>
    </main>
  );
}
