"use client";

import { useState } from "react";
import { groundedOnly, type Advisory, type CheckResponse, type Status, type TripResponse } from "@/lib/contract";
import { formatAgo, formatTime, minutesSince, toLocalInput } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { AdvisoryCard } from "./AdvisoryCard";
import { Icon, statusIcon } from "./icons";
import { MapView } from "./MapView";
import s from "./views.module.css";

export type DepartChoice = "now" | "later_today" | "tomorrow" | "pick";

type Common = {
  onCheckAnother: () => void;
  onRefresh: () => void;
};
type PlaceProps = Common & {
  kind: "place";
  data: CheckResponse;
  onTrip: (from: string) => void;
  tripError: Key | null;
};
type TripProps = Common & {
  kind: "trip";
  data: TripResponse;
  depart: DepartChoice;
  pickTime: string;
  onDepart: (d: DepartChoice, pickTime?: string) => void;
};

function headline(t: ReturnType<typeof useI18n>["t"], kind: "place" | "trip", status: Status, n: number, place: string) {
  if (kind === "place") {
    if (status === "clear") return t("clearHead", { place });
    if (status === "take_action") return t("warnHead", { place });
    return n === 1 ? t("headsHead1", { place }) : t("headsHead", { n, place });
  }
  if (status === "clear") return t("routeClearHead", { place });
  if (status === "take_action") return t("routeWarnHead", { place });
  return n === 1 ? t("routeHead1", { place }) : t("routeHead", { n, place });
}

export function Results(props: PlaceProps | TripProps) {
  const { t, lang } = useI18n();
  const [selected, setSelected] = useState<string | null>(null);
  const [tripOpen, setTripOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [areaOpen, setAreaOpen] = useState(false);

  const data = props.data;
  const all = groundedOnly(data.advisories);
  const primary = props.kind === "trip" ? all.filter((a) => a.relation === "on_route").sort((a, b) => (a.route_order ?? 99) - (b.route_order ?? 99)) : all;
  const area = props.kind === "trip" ? all.filter((a) => a.relation === "near_route") : [];
  const placeLabel = props.kind === "trip" ? props.data.to.label : props.data.query.label;
  const status = data.status;
  const statusKind = status === "clear" ? "clear" : status;
  const stale = minutesSince(data.checked_at) > 30;

  const selectFromMap = (id: string) => {
    setSelected(id);
    if (area.some((a) => a.id === id)) setAreaOpen(true);
    requestAnimationFrame(() => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(`adv-${id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    });
  };

  const departLabels: Record<DepartChoice, string> = { now: t("now"), later_today: t("later"), tomorrow: t("tomorrow"), pick: t("pick") };
  const leavingText =
    props.kind === "trip"
      ? props.depart === "pick" && props.pickTime
        ? formatTime(new Date(props.pickTime).toISOString(), lang)
        : departLabels[props.depart]
      : "";

  const card = (a: Advisory) => <AdvisoryCard key={a.id} a={a} selected={selected === a.id} onSelect={setSelected} />;
  const now = new Date();

  return (
    <main className={`${s.results} ${props.kind === "place" ? s.noControls : ""}`}>
      <section className={`${s.status} ${s["status_" + statusKind]} ${s.areaStatus}`} aria-labelledby="page-h1">
        <span className={`badge ${status === "clear" ? "badge-clear" : status === "take_action" ? "badge-warn" : "badge-heads"}`}>
          <Icon name={statusIcon(statusKind)} size={18} stroke={2.4} />
          {status === "clear" ? t("allClear") : status === "take_action" ? t("officialWarning") : t("goodToKnow")}
        </span>
        <h1 id="page-h1" tabIndex={-1} className={s.h1}>{headline(t, props.kind, status, primary.length, placeLabel)}</h1>
        <p>{data.summary}</p>
        {status === "take_action" && primary[0] ? (
          <>
            <a className="btn btn-danger press" href={primary.find((a) => a.severity === "take_action")?.sources[0].url ?? primary[0].sources[0].url} target="_blank" rel="noopener noreferrer">
              {t("readAlert")}
              <Icon name="external" size={20} stroke={2.2} />
              <span className="sr-only">{t("newTab")}</span>
            </a>
            <p className={s.strong}>{t("officials")}</p>
          </>
        ) : null}
        {props.kind === "trip" ? <p className={s.strong}>{t("leavingStatus", { when: leavingText })}</p> : null}
        {stale ? (
          <div className={s.stale}>
            <p>{t("staleNote", { ago: formatAgo(data.checked_at, lang) })}</p>
            <button className="btn btn-secondary press" onClick={props.onRefresh}>
              <Icon name="refresh" size={20} />
              {t("refresh")}
            </button>
          </div>
        ) : (
          <p className={s.checked}>{t("checkedAgo", { ago: formatAgo(data.checked_at, lang) })}</p>
        )}
      </section>

      {props.kind === "trip" ? (
        <div className={`${s.stack10} ${s.areaControls}`}>
          <p className={s.strong}>{t("leaving")}</p>
          <div role="group" aria-label={t("leaving")} className={s.wrapRow}>
            {(Object.keys(departLabels) as DepartChoice[]).map((k) => (
              <button
                key={k}
                className="chip press"
                aria-pressed={props.depart === k}
                onClick={() => props.depart !== k && props.onDepart(k)}
              >
                {props.depart === k ? <Icon name="clear" size={18} stroke={3} /> : null}
                {departLabels[k]}
              </button>
            ))}
          </div>
          {props.depart === "pick" ? (
            <label className={s.stack8}>
              <span className={s.strong}>{t("timeLabel")}</span>
              <input
                type="datetime-local"
                className="field"
                defaultValue={props.pickTime}
                min={toLocalInput(now)}
                max={toLocalInput(new Date(now.getTime() + 48 * 3600_000))}
                onChange={(e) => e.target.value && props.onDepart("pick", e.target.value)}
              />
            </label>
          ) : null}
          {props.data.recheck_suggested ? (
            <div className={`card ${s.nudge}`}>
              <p className={s.nudgeText}>
                <Icon name="clock" size={24} style={{ color: "var(--accent)", marginTop: 1 }} />
                {t("recheck")}
              </p>
              <button className="btn btn-secondary press" onClick={props.onRefresh}>{t("checkAgain")}</button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className={`${s.mapBox} ${s.areaMap}`}>
        <MapView
          mode={props.kind}
          lang={lang}
          label={props.kind === "trip" ? t("mapTrip") : t("mapPlace")}
          advisories={all}
          place={props.kind === "trip" ? props.data.to : props.data.query}
          route={props.kind === "trip" ? props.data.route.geometry.coordinates : null}
          selectedId={selected}
          onSelect={selectFromMap}
        />
        {props.kind === "trip" ? (
          <div className={s.legend} aria-hidden="true">
            <span><i className={s.legDot} />{t("legendRoute")}</span>
            {area.length ? <span><i className={s.legRing} />{t("legendArea")}</span> : null}
          </div>
        ) : null}
      </div>

      <div className={`${s.stack20} ${s.areaList}`}>
        {props.kind === "place" ? (
          tripOpen ? (
            <form
              className={`card ${s.tripForm}`}
              onSubmit={(e) => {
                e.preventDefault();
                props.onTrip(from);
              }}
              noValidate
            >
              <p className={s.h3}>{t("travelQ")}</p>
              <label htmlFor="from" className={s.strong}>{t("startLabel")}</label>
              <input id="from" className="field" value={from} onChange={(e) => setFrom(e.target.value)} autoComplete="off" enterKeyHint="search" autoFocus aria-invalid={props.tripError ? true : undefined} />
              {props.tripError ? (
                <p className="field-error" role="alert">
                  <Icon name="alertCircle" size={22} stroke={2.2} />
                  {t(props.tripError)}
                </p>
              ) : null}
              <button type="submit" className="btn btn-primary press">{t("checkRoute")}</button>
              <button type="button" className="btn btn-text" onClick={() => setTripOpen(false)}>{t("cancel")}</button>
            </form>
          ) : (
            <button className="row-link press" onClick={() => setTripOpen(true)}>
              <Icon name="route" size={28} style={{ color: "var(--accent)" }} />
              <span className={s.rowText}>
                <span className={s.rowTitle} style={{ color: "var(--accent)" }}>{t("travelQ")}</span>
                <span className="muted" style={{ color: "var(--ink-2)" }}>{t("travelSub")}</span>
              </span>
              <Icon name="chevronRight" size={22} stroke={2.2} />
            </button>
          )
        ) : (
          <h2 className={s.h2}>{t("onRoute")}</h2>
        )}

        {primary.map(card)}
        {props.kind === "trip" && primary.length === 0 ? <p>{t("onRouteNone")}</p> : null}

        {area.length ? (
          <section className={s.areaSection} aria-labelledby="area-h">
            <button className={s.areaToggle} aria-expanded={areaOpen} aria-controls="area-list" onClick={() => setAreaOpen((o) => !o)}>
              <span className={s.rowText}>
                <span id="area-h" className={s.rowTitle}>{t("areaTitle")}</span>
                <span className="muted">{t("areaSummary", { n: area.length, r: props.kind === "trip" ? props.data.nearby_radius_miles : 15 })}</span>
              </span>
              <span className={s.areaBtn}>
                {areaOpen ? t("areaHide") : t("areaShow")}
                <Icon name="chevronDown" size={18} stroke={2.6} style={{ transform: areaOpen ? "rotate(180deg)" : "none", transition: "transform 200ms var(--ease-out)" }} />
              </span>
            </button>
            {areaOpen ? (
              <div id="area-list" className={s.stack20}>
                {area.map(card)}
              </div>
            ) : null}
          </section>
        ) : null}

        <section className={`card ${s.closing}`}>
          <p className={s.strong}>{t("thatsAll", { place: props.kind === "trip" ? `${props.data.from.label} → ${placeLabel}` : placeLabel })}</p>
          <p className="muted">{t("checkedAgo", { ago: formatAgo(data.checked_at, lang) })}</p>
          <button className="btn btn-primary press" onClick={props.onCheckAnother}>{t("checkAnother")}</button>
          <details className={s.how}>
            <summary className={s.howLink}>
              <Icon name="seal" size={22} />
              {t("howCheck")}
            </summary>
            <div className={s.stack8}>
              <p>{t("how1")}</p>
              <p>{t("how2")}</p>
              <p>{t("how3")}</p>
            </div>
          </details>
          <p className="muted">{t("disclaimer")}</p>
        </section>
      </div>
    </main>
  );
}
