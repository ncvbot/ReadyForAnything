"use client";

import type { OverviewResponse, Place } from "@/lib/contract";
import { useI18n, type Key } from "@/lib/i18n";
import { Icon } from "./icons";
import s from "./views.module.css";

const EXAMPLES = ["Palm Springs, CA", "Malibu, CA", "San Diego, CA"];

export function Home(props: {
  q: string;
  setQ: (v: string) => void;
  onCheck: (q: string) => void;
  onLive: () => void;
  overview: OverviewResponse | null;
  error: { key: Key; candidates?: Place[] } | null;
}) {
  const { t } = useI18n();
  const { overview, error } = props;

  return (
    <main className={s.narrow}>
      <form
        className={s.stack12}
        onSubmit={(e) => {
          e.preventDefault();
          props.onCheck(props.q);
        }}
        noValidate
      >
        {/* Space is reserved so the form doesn't jump when the count arrives. */}
        <p className={s.overview} aria-live="polite">
          {overview ? (
            <span className="rise">
              {overview.total > 0 ? t("overviewLine", { n: overview.total, region: overview.region_label }) : t("overviewNone", { region: overview.region_label })}{" "}
              {overview.total > 0 ? t("seeIf") : null}
            </span>
          ) : null}
        </p>
        <h1 className={s.h1}>
          <label htmlFor="q" id="page-h1" tabIndex={-1}>
            {t("inputLabel")}
          </label>
        </h1>
        <input
          id="q"
          className="field"
          value={props.q}
          onChange={(e) => props.setQ(e.target.value)}
          autoComplete="off"
          enterKeyHint="search"
          aria-describedby={error ? "q-err q-help" : "q-help"}
          aria-invalid={error ? true : undefined}
        />
        {error ? (
          <div id="q-err" role="alert" className={s.stack8}>
            <p className="field-error">
              <Icon name="alertCircle" size={22} stroke={2.2} style={{ marginTop: 1 }} />
              {t(error.key)}
            </p>
            {error.candidates?.length ? (
              <div className={s.stack8}>
                <p className="muted">{t("didYouMean")}</p>
                <div className={s.wrapRow}>
                  {error.candidates.map((c) => (
                    <button key={c.label} type="button" className="chip press" onClick={() => { props.setQ(c.label); props.onCheck(c.label); }}>
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        <p id="q-help" className="muted">{t("helper")}</p>
        <button type="submit" className="btn btn-primary btn-block press">{t("check")}</button>
      </form>

      <div className={s.stack8}>
        <p className="muted">{t("examples")}</p>
        <div className={s.wrapRow}>
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="chip press" onClick={() => { props.setQ(ex); props.onCheck(ex); }}>
              {ex.replace(", CA", "")}
            </button>
          ))}
        </div>
      </div>

      <button type="button" className="row-link press" onClick={props.onLive}>
        <Icon name="map" size={28} style={{ color: "var(--accent)" }} />
        <span className={s.rowText}>
          <span className={s.rowTitle}>{t("liveMap")}</span>
          {overview?.context ? <span className="muted">{overview.context}</span> : null}
        </span>
        <Icon name="chevronRight" size={22} stroke={2.2} />
      </button>

      <p className="muted">{t("disclaimer")}</p>
    </main>
  );
}
