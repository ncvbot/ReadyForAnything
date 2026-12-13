"use client";

import type { Advisory, HazardType, OverviewResponse, Place } from "@/lib/contract";
import { useI18n, type Key } from "@/lib/i18n";
import { AdvisoryCard } from "./AdvisoryCard";
import { SearchBar } from "./SearchBar";
import { Templates } from "./Templates";
import type { Template } from "@/lib/templates";
import { HazardIcon, Icon } from "./icons";
import s from "./Shell.module.css";

const EXAMPLES = ["Palm Springs, CA", "Malibu, CA", "San Diego, CA"];

type Props = {
  q: string;
  setQ: (v: string) => void;
  onCheck: (q: string) => void;
  overview: OverviewResponse | null;
  error: { key: Key; candidates?: Place[] } | null;
  revealed: boolean;
  setRevealed: (v: boolean) => void;
  hidden: Set<HazardType>;
  toggleType: (t: HazardType) => void;
  selected: Advisory | null;
  onCloseSelected: () => void;
  onRunTemplate: (t: Template) => void;
  templateError: { id: string; key: Key } | null;
};

/* The pin at the top: how many advisories are active, and the way into the clear map. */
function OverviewPin({ overview, onClick }: { overview: OverviewResponse | null; onClick: () => void }) {
  const { t } = useI18n();
  if (!overview) return <div className={s.pinWrap}><div className={`${s.pin} ${s.pinGhost}`} aria-hidden="true" /></div>;
  return (
    <div className={s.pinWrap}>
    <button type="button" className={`press rise ${s.pin}`} onClick={onClick}>
      <span className={s.pinDot} aria-hidden="true" />
      <span className={s.pinText}>
        {overview.total > 0 ? t("overviewLine", { n: overview.total, region: overview.region_label }) : t("overviewNone", { region: overview.region_label })}
      </span>
      <span className={s.pinCta}>
        {t("viewMap")}
        <Icon name="chevronRight" size={18} stroke={2.6} />
      </span>
    </button>
    </div>
  );
}

export function Home(props: Props) {
  const { t } = useI18n();
  const { overview, error } = props;

  const errorBlock = error ? (
    <div id="q-err" role="alert" className={s.homeError}>
      <p className="field-error">
        <Icon name="alertCircle" size={22} stroke={2.2} style={{ marginTop: 1 }} />
        {t(error.key)}
      </p>
      {error.candidates?.length ? (
        <div className={s.chips}>
          {error.candidates.map((c) => (
            <button key={c.label} type="button" className="chip press" onClick={() => { props.setQ(c.label); props.onCheck(c.label); }}>
              {c.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  ) : null;

  if (props.revealed) {
    // The clear map: a compact search top-left, type filters beside it, a detail card when a marker is tapped.
    return (
      <>
        <div className={s.mapTop}>
          <div className={s.mapSearch}>
            <SearchBar
              id="q"
              size="md"
              label={t("searchLabel")}
              placeholder={t("helper")}
              value={props.q}
              onChange={props.setQ}
              onSubmit={props.onCheck}
              onBack={() => props.setRevealed(false)}
              invalid={!!error}
              describedBy={error ? "q-err" : undefined}
            />
            {errorBlock ? <div className={s.floatCard}>{errorBlock}</div> : null}
          </div>
          {overview ? (
            <div role="group" aria-label={t("filterLabel")} className={s.filters}>
              {overview.by_type.map(({ type, count }) => {
                const on = !props.hidden.has(type);
                return (
                  <button key={type} className={`press ${s.filter}`} aria-pressed={on} onClick={() => props.toggleType(type)}>
                    <HazardIcon type={type} size={18} />
                    {t(`type_${type}` as Key)}
                    <span className={s.count}>{count}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        <h1 id="page-h1" tabIndex={-1} className="sr-only">{t("liveTitle")}</h1>
        {props.selected ? (
          <div className={`rise ${s.mapDetail}`}>
            <button className={s.detailClose} onClick={props.onCloseSelected} aria-label={t("close")}>
              <Icon name="close" size={20} stroke={2.4} />
            </button>
            <AdvisoryCard a={props.selected} open />
          </div>
        ) : (
          <p className={s.mapHint}>{t("tapMarker")}</p>
        )}
      </>
    );
  }

  return (
    <>
      <OverviewPin overview={overview} onClick={() => props.setRevealed(true)} />
      <div className={s.center}>
        <div className={`rise ${s.homeCard}`}>
          <h1 className={s.homeTitle}>
            <label htmlFor="q" id="page-h1" tabIndex={-1}>{t("inputLabel")}</label>
          </h1>
          <SearchBar
            id="q"
            label={t("inputLabel")}
            placeholder={t("helper")}
            value={props.q}
            onChange={props.setQ}
            onSubmit={props.onCheck}
            invalid={!!error}
            describedBy={error ? "q-err" : undefined}
          />
          {errorBlock}
          <div className={s.examples}>
            <span className={s.examplesLabel}>{t("examples")}</span>
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" className={`press ${s.example}`} onClick={() => { props.setQ(ex); props.onCheck(ex); }}>
                {ex.replace(", CA", "")}
              </button>
            ))}
          </div>
          <Templates onRun={props.onRunTemplate} runError={props.templateError} />
        </div>
        <p className={s.footNote}>{t("disclaimer")}</p>
      </div>
    </>
  );
}
