"use client";

import { useState } from "react";
import { groundedOnly, type Advisory, type CheckResponse, type Status, type TripResponse } from "@/lib/contract";
import { formatAgo, formatMiles, formatTime, minutesSince, toLocalInput } from "@/lib/format";
import { INTL_LOCALE, useI18n, type Key } from "@/lib/i18n";
import { AdvisoryCard } from "./AdvisoryCard";
import { SearchBar } from "./SearchBar";
import { Icon, statusIcon } from "./icons";
import { timeOfDay, useTemplates } from "@/lib/templates";
import ts from "./Templates.module.css";
import s from "./Shell.module.css";


type Common = {
  selected: string | null;
  onSelect: (id: string | null) => void;
  onRefresh: () => void;
  onHome: () => void;
  onCheck: (q: string) => void;
  /** pickTime: a datetime-local value within the next 48 hours, or "" to leave now. */
  onTrip: (from: string, to: string, pickTime: string) => void;
  tripError: Key | null;
};
type PlaceProps = Common & { kind: "place"; data: CheckResponse; q: string; setQ: (v: string) => void };
type TripProps = Common & {
  kind: "trip";
  data: TripResponse;
  onBack: () => void;
  pickTime: string;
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

function formatDuration(min: number, locale: string) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  const f = (n: number, unit: "hour" | "minute") => new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(n);
  return h ? `${f(h, "hour")} ${m ? f(m, "minute") : ""}`.trim() : f(m, "minute");
}

/* From / To fields stacked, with a swap button: the directions box. */
export function Directions(props: {
  from: string;
  to: string;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
  when: string;
  setWhen: (v: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  error: Key | null;
  autoFocusFrom?: boolean;
}) {
  const { t, lang } = useI18n();
  const [timeOpen, setTimeOpen] = useState(!!props.when);
  const [timeErr, setTimeErr] = useState(false);
  const now = new Date();
  const max = new Date(now.getTime() + 48 * 3600_000);
  return (
    <form
      className={s.dir}
      onSubmit={(e) => {
        e.preventDefault();
        if (props.when) {
          // Departure must be from now to 48 hours ahead (a minute of slack for the time spent typing).
          const at = new Date(props.when).getTime();
          if (Number.isNaN(at) || at < Date.now() - 60_000 || at > Date.now() + 48 * 3600_000) {
            setTimeErr(true);
            document.getElementById("when")?.focus();
            return;
          }
        }
        setTimeErr(false);
        props.onSubmit();
      }}
      noValidate
    >
      <div className={s.dirRow}>
        <button type="button" className={s.iconBtn} onClick={props.onBack} aria-label={t("back")}>
          <Icon name="back" size={22} stroke={2.4} />
        </button>
        <div className={s.dirFields}>
          <div className={s.dirField}>
            <span className={s.dirDotFrom} aria-hidden="true" />
            <label htmlFor="from" className="sr-only">{t("tripFrom")}</label>
            <input
              id="from"
              value={props.from}
              onChange={(e) => props.setFrom(e.target.value)}
              placeholder={t("fromPlaceholder")}
              autoComplete="off"
              autoFocus={props.autoFocusFrom}
              aria-invalid={props.error ? true : undefined}
              aria-describedby={props.error ? "trip-err" : undefined}
            />
          </div>
          <span className={s.dirConnector} aria-hidden="true" />
          <div className={s.dirField}>
            <span className={s.dirDotTo} aria-hidden="true">
              <Icon name="pin" size={18} stroke={2.4} />
            </span>
            <label htmlFor="to" className="sr-only">{t("tripTo")}</label>
            <input id="to" value={props.to} onChange={(e) => props.setTo(e.target.value)} placeholder={t("toPlaceholder")} autoComplete="off" />
          </div>
        </div>
        <button
          type="button"
          className={s.iconBtn}
          aria-label={t("swap")}
          onClick={() => {
            const f = props.from;
            props.setFrom(props.to);
            props.setTo(f);
          }}
        >
          <Icon name="swap" size={22} stroke={2.2} />
        </button>
      </div>
      {props.error ? (
        <p id="trip-err" className="field-error" role="alert">
          <Icon name="alertCircle" size={22} stroke={2.2} />
          {t(props.error)}
        </p>
      ) : null}
      {timeOpen ? (
        <div className={s.when}>
          <label htmlFor="when" className={s.whenLabel}>{t("timeLabel")}</label>
          <div className={s.whenRow}>
            <input
              id="when"
              type="datetime-local"
              className={s.whenInput}
              value={props.when}
              min={toLocalInput(now)}
              max={toLocalInput(max)}
              onChange={(e) => {
                props.setWhen(e.target.value);
                setTimeErr(false);
              }}
              aria-invalid={timeErr || undefined}
              aria-describedby={timeErr ? "when-err" : undefined}
            />
            <button
              type="button"
              className={s.linkBtn}
              onClick={() => {
                props.setWhen("");
                setTimeErr(false);
                setTimeOpen(false);
              }}
            >
              {t("leaveNow")}
            </button>
          </div>
          {timeErr ? (
            <p id="when-err" className="field-error" role="alert">
              <Icon name="alertCircle" size={20} stroke={2.2} />
              {t("errTime")}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className={s.dirFoot}>
        {timeOpen ? <span /> : (
          <button type="button" className={s.whenToggle} onClick={() => setTimeOpen(true)}>
            <Icon name="clock" size={18} stroke={2.2} />
            {props.when ? t("leavingStatus", { when: formatTime(new Date(props.when).toISOString(), lang) }) : t("leavingStatus", { when: t("now") })}
            <span className={s.whenChange}>{t("change")}</span>
          </button>
        )}
        <button type="submit" className={`press ${s.dirGo}`}>
          <Icon name="route" size={20} stroke={2.2} />
          {t("checkRoute")}
        </button>
      </div>
    </form>
  );
}

export function Results(props: PlaceProps | TripProps) {
  const { t, lang } = useI18n();
  const data = props.data;
  const isTrip = props.kind === "trip";
  const [dirOpen, setDirOpen] = useState(isTrip);
  const [from, setFrom] = useState(isTrip ? (data as TripResponse).from.label : "");
  const [to, setTo] = useState(isTrip ? (data as TripResponse).to.label : (data as CheckResponse).query.label);
  const [areaOpen, setAreaOpen] = useState(false);
  const [when, setWhen] = useState(props.kind === "trip" ? props.pickTime : "");
  const templates = useTemplates();
  const [savedTpl, setSavedTpl] = useState(false);
  const saveTemplate = () => {
    if (props.kind === "trip") templates.add({ name: "", from: props.data.from.label, to: props.data.to.label, leaveAt: timeOfDay(props.pickTime) });
    else templates.add({ name: "", from: "", to: props.data.query.label, leaveAt: "" });
    setSavedTpl(true);
  };

  const all = groundedOnly(data.advisories);
  const primary = isTrip ? all.filter((a) => a.relation === "on_route").sort((a, b) => (a.route_order ?? 99) - (b.route_order ?? 99)) : all;
  const area = isTrip ? all.filter((a) => a.relation === "near_route") : [];
  const placeLabel = props.kind === "trip" ? props.data.to.label : props.data.query.label;
  const status = data.status;
  const stale = minutesSince(data.checked_at) > 30;
  const toggle = (id: string) => props.onSelect(props.selected === id ? null : id);
  // A selection made on the map opens its row, even inside the collapsed "in the area" group.
  const areaShown = areaOpen || area.some((a) => a.id === props.selected);

  const row = (a: Advisory) => <AdvisoryCard key={a.id} a={a} open={props.selected === a.id} onToggle={toggle} />;

  const tripMeta =
    props.kind === "trip"
      ? [
          props.data.route.distance_miles != null ? formatMiles(props.data.route.distance_miles, lang) : null,
          props.data.route.duration_minutes != null ? formatDuration(props.data.route.duration_minutes, INTL_LOCALE[lang]) : null,
          t("leavingStatus", { when: props.pickTime ? formatTime(new Date(props.pickTime).toISOString(), lang) : t("now") }),
        ].filter(Boolean)
      : [];
  const warnUrl = status === "take_action" && primary.length ? (primary.find((a) => a.severity === "take_action") ?? primary[0]).sources[0].url : null;

  return (
    <aside className={s.panel} aria-labelledby="page-h1">
      <div className={s.panelHead}>
        {dirOpen ? (
          <Directions
            from={from}
            to={to}
            setFrom={setFrom}
            setTo={setTo}
            error={props.tripError}
            autoFocusFrom={!isTrip}
            when={when}
            setWhen={setWhen}
            onSubmit={() => props.onTrip(from, to, when)}
            onBack={props.kind === "trip" ? props.onBack : () => setDirOpen(false)}
          />
        ) : props.kind === "place" ? (
          <>
            <SearchBar id="q" size="md" label={t("searchLabel")} placeholder={t("helper")} value={props.q} onChange={props.setQ} onSubmit={props.onCheck} onBack={props.onHome} />
            <div className={s.headActions}>
              <button className={`press ${s.action}`} onClick={() => setDirOpen(true)}>
                <span className={s.actionIcon}><Icon name="route" size={20} stroke={2.2} /></span>
                {t("directions")}
              </button>
            </div>
          </>
        ) : null}

      </div>

      <div className={s.panelBody}>
        <section className={`${s.summary} ${s["sum_" + status]}`}>
          <div className={s.sumRow}>
            <span className={s.sumIcon}>
              <Icon name={statusIcon(status === "clear" ? "clear" : status)} size={22} stroke={2.6} />
            </span>
            <div className={s.sumText}>
              <p className={s.sumLabel}>{status === "clear" ? t("allClear") : status === "take_action" ? t("officialWarning") : t("goodToKnow")}</p>
              <h1 id="page-h1" tabIndex={-1} className={s.sumHead}>{headline(t, props.kind, status, primary.length, placeLabel)}</h1>
            </div>
          </div>
          {data.summary ? <p className={s.sumBody}>{data.summary}</p> : null}
          {tripMeta.length ? <p className={s.tripMeta}>{tripMeta.join(" · ")}</p> : null}
          {warnUrl ? (
            <>
              <a className={`press ${s.alertBtn}`} href={warnUrl} target="_blank" rel="noopener noreferrer">
                {t("readAlert")}
                <Icon name="external" size={18} stroke={2.4} />
                <span className="sr-only">{t("newTab")}</span>
              </a>
              <p className={s.officials}>{t("officials")}</p>
            </>
          ) : null}
          <p className={s.checked}>
            {stale ? t("staleNote", { ago: formatAgo(data.checked_at, lang) }) : t("checkedAgo", { ago: formatAgo(data.checked_at, lang) })}
            {stale || (props.kind === "trip" && props.data.recheck_suggested) ? (
              <button className={s.linkBtn} onClick={props.onRefresh}>
                <Icon name="refresh" size={16} stroke={2.4} />
                {stale ? t("refresh") : t("checkAgain")}
              </button>
            ) : null}
          </p>
          <p className={ts.saveRow}>
            {savedTpl ? (
              <span className={ts.saved} role="status">
                <Icon name="clear" size={18} stroke={2.6} />
                {t("tplSavedDone")}
              </span>
            ) : (
              <button className={s.linkBtn} onClick={saveTemplate}>
                <Icon name="bookmark" size={16} stroke={2.4} />
                {t("tplSave")}
              </button>
            )}
          </p>
        </section>

        {primary.length || isTrip ? (
          <section className={s.listSection} aria-labelledby="list-h">
            <h2 id="list-h" className={s.listHead}>
              {isTrip ? t("onRoute") : t("advisories")}
              <span className={s.listCount}>{primary.length}</span>
            </h2>
            {primary.length ? <div className={s.list}>{primary.map(row)}</div> : <p className={s.empty}>{t("onRouteNone")}</p>}
          </section>
        ) : null}

        {area.length ? (
          <section className={s.listSection}>
            <button className={s.areaToggle} aria-expanded={areaShown} aria-controls="area-list" onClick={() => setAreaOpen(!areaShown)}>
              <span className={s.areaRing} aria-hidden="true" />
              <span className={s.areaText}>{t("moreInArea", { n: area.length })}</span>
              <Icon name="chevronDown" size={20} stroke={2.4} style={{ transform: areaShown ? "rotate(180deg)" : "none", transition: "transform 200ms var(--ease-out)" }} />
            </button>
            {areaShown ? (
              <div id="area-list" className={s.list}>
                <p className={s.areaNote}>{t("areaSummary", { n: area.length, r: props.kind === "trip" ? props.data.nearby_radius_miles : 10 })}</p>
                {area.map(row)}
              </div>
            ) : null}
          </section>
        ) : null}

        <footer className={s.panelFoot}>
          <details className={s.how}>
            <summary>
              <Icon name="seal" size={18} stroke={2.2} />
              {t("howCheck")}
            </summary>
            <p>{t("how1")}</p>
            <p>{t("how2")}</p>
            <p>{t("how3")}</p>
          </details>
          <p>{t("disclaimer")}</p>
        </footer>
      </div>
    </aside>
  );
}
