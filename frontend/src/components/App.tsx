"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { groundedOnly, type CheckResponse, type Depart, type ErrorCode, type HazardType, type OverviewResponse, type Place, type TripResponse } from "@/lib/contract";
import { api, ApiError } from "@/lib/api-client";
import { nextLeave, type Template } from "@/lib/templates";
import { useI18n, type Key } from "@/lib/i18n";
import { Header } from "./Header";
import { Home } from "./Home";
import { Loading } from "./Loading";
import { MapView } from "./MapView";
import { Results } from "./Results";
import s from "./Shell.module.css";

type View =
  | { name: "home" }
  | { name: "loading"; subject: string }
  | { name: "place"; data: CheckResponse }
  | { name: "trip"; data: TripResponse; place: CheckResponse | null };

const ERR_KEY: Record<ErrorCode, Key> = {
  empty_query: "errEmpty",
  location_not_found: "errNotFound",
  outside_coverage: "errOutside",
  upstream_unavailable: "errUpstream",
  contract_violation: "errContract",
  bad_request: "errEmpty",
};

const MIN_LOADING_MS = 1800; // let the checklist read as progress, not a flash
const DESKTOP = "(min-width: 1024px)";

function useDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(DESKTOP);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  );
}

export function App() {
  const { t, lang } = useI18n();
  const desktop = useDesktop();
  const [view, setView] = useState<View>({ name: "home" });
  const [q, setQ] = useState("");
  const [homeError, setHomeError] = useState<{ key: Key; candidates?: Place[] } | null>(null);
  const [tripError, setTripError] = useState<Key | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [pickTime, setPickTime] = useState(""); // departure for trips; "" means now
  const [revealed, setRevealed] = useState(false); // home: the map shown clear, search tucked away
  const [hidden, setHidden] = useState<Set<HazardType>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const lastTrip = useRef<{ from: string; to: string } | null>(null);
  const lastPlace = useRef<string>("");
  const [templateRun, setTemplateRun] = useState<string | null>(null); // the template whose trip is running, to show its error on its card

  // Overview for the pin and the live map. Re-fetch when the language changes.
  useEffect(() => {
    let live = true;
    api.overview(lang).then((d) => live && setOverview(d)).catch(() => live && setOverview(null));
    return () => {
      live = false;
    };
  }, [lang]);

  // Move focus to the new screen's heading so screen readers announce it (PRD §16).
  useEffect(() => {
    if (view.name === "home" && !revealed) return;
    requestAnimationFrame(() => document.getElementById("page-h1")?.focus({ preventScroll: true }));
  }, [view.name, revealed]);

  // Escape on the clear map brings the search back.
  useEffect(() => {
    if (!revealed) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (selected ? setSelected(null) : setRevealed(false));
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealed, selected]);

  const withMinDelay = async <T,>(p: Promise<T>) => {
    const [r] = await Promise.allSettled([p, new Promise((res) => setTimeout(res, MIN_LOADING_MS))]);
    if (r.status === "rejected") throw r.reason;
    return r.value;
  };

  const check = useCallback(
    async (query: string) => {
      if (!query.trim()) {
        setHomeError({ key: "errEmpty" });
        setView({ name: "home" });
        requestAnimationFrame(() => document.getElementById("q")?.focus());
        return;
      }
      setHomeError(null);
      setSelected(null);
      lastPlace.current = query;
      setView({ name: "loading", subject: query });
      try {
        const data = await withMinDelay(api.check({ location: query, lang }));
        setQ(data.query.label);
        setRevealed(false);
        setView({ name: "place", data });
      } catch (e) {
        const body = e instanceof ApiError ? e.body : null;
        setHomeError({ key: body?.candidates?.length ? "errAmbiguous" : body ? ERR_KEY[body.error] : "errUpstream", candidates: body?.candidates });
        setView({ name: "home" });
        requestAnimationFrame(() => document.getElementById("q")?.focus());
      }
    },
    [lang],
  );

  const toDepart = (pt: string): Depart => (pt ? new Date(pt).toISOString() : "now");

  const trip = useCallback(
    async (from: string, to: string, pt: string, place: CheckResponse | null) => {
      if (!from.trim() || !to.trim()) {
        setTripError("errEmpty");
        return;
      }
      setTripError(null);
      setSelected(null);
      lastTrip.current = { from, to };
      setPickTime(pt);
      const prev = view;
      setView({ name: "loading", subject: `${from} → ${to}` });
      try {
        const data = await withMinDelay(api.trip({ from, to, depart: toDepart(pt), nearby_radius_miles: 10, lang }));
        setView({ name: "trip", data, place });
      } catch (e) {
        const body = e instanceof ApiError ? e.body : null;
        setTripError(body ? ERR_KEY[body.error] : "errUpstream");
        setView(prev.name === "loading" ? { name: "home" } : prev);
      }
    },
    [lang, view],
  );

  // Language change on a results screen: re-run so the summaries come back translated.
  const prevLang = useRef(lang);
  useEffect(() => {
    if (prevLang.current === lang) return;
    prevLang.current = lang;
    if (view.name === "place") check(lastPlace.current);
    if (view.name === "trip" && lastTrip.current) trip(lastTrip.current.from, lastTrip.current.to, pickTime, view.place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const runTemplate = (tpl: Template) => {
    if (tpl.from.trim()) {
      setTemplateRun(tpl.id);
      trip(tpl.from, tpl.to, nextLeave(tpl.leaveAt), null);
    } else {
      setTemplateRun(null);
      setQ(tpl.to);
      check(tpl.to);
    }
  };

  const goHome = () => {
    setView({ name: "home" });
    setTripError(null);
    setSelected(null);
    setRevealed(false);
  };

  const liveAdvisories = useMemo(() => groundedOnly(overview?.advisories ?? []).filter((a) => !hidden.has(a.type)), [overview, hidden]);
  const isResults = view.name === "place" || view.name === "trip";
  const blurred = !isResults && !revealed;

  // Keep markers clear of whatever floats over the map.
  const padding = isResults
    ? desktop
      ? { top: 24, right: 24, bottom: 24, left: 460 }
      : { top: 16, right: 16, bottom: 16, left: 16 }
    : revealed
      ? { top: desktop ? 96 : 150, right: 24, bottom: 24, left: 24 }
      : { top: 24, right: 24, bottom: 24, left: 24 };

  const map =
    view.name === "place" ? (
      <MapView mode="place" lang={lang} label={t("mapPlace")} advisories={groundedOnly(view.data.advisories)} place={view.data.query} selectedId={selected} onSelect={setSelected} padding={padding} />
    ) : view.name === "trip" ? (
      <MapView
        mode="trip"
        lang={lang}
        label={t("mapTrip")}
        advisories={groundedOnly(view.data.advisories)}
        place={view.data.to}
        route={view.data.route.geometry.coordinates}
        selectedId={selected}
        onSelect={setSelected}
        padding={padding}
      />
    ) : (
      <MapView mode="live" lang={lang} label={t("mapLive")} advisories={liveAdvisories} selectedId={selected} onSelect={setSelected} padding={padding} />
    );

  return (
    <div className={s.app}>
      <Header onHome={goHome} />
      <main className={`${s.stage} ${isResults ? s.stageResults : ""}`}>
        <div className={`${s.map} ${blurred ? s.blurred : ""}`} aria-hidden={blurred || undefined} inert={blurred || undefined}>
          {map}
        </div>
        {blurred ? <div className={s.veil} aria-hidden="true" /> : null}

        {view.name === "home" ? (
          <Home
            q={q}
            setQ={setQ}
            onCheck={check}
            overview={overview}
            error={homeError}
            revealed={revealed}
            setRevealed={(v) => {
              setRevealed(v);
              setSelected(null);
              if (!v) requestAnimationFrame(() => document.getElementById("q")?.focus());
            }}
            hidden={hidden}
            toggleType={(type) =>
              setHidden((h) => {
                const n = new Set(h);
                if (n.has(type)) n.delete(type);
                else n.add(type);
                return n;
              })
            }
            selected={liveAdvisories.find((a) => a.id === selected) ?? null}
            onCloseSelected={() => setSelected(null)}
            onRunTemplate={runTemplate}
            templateError={tripError && templateRun ? { id: templateRun, key: tripError } : null}
          />
        ) : view.name === "loading" ? (
          <Loading subject={view.subject} />
        ) : view.name === "place" ? (
          <Results
            key={`place-${view.data.query.label}-${view.data.checked_at}`}
            kind="place"
            data={view.data}
            q={q}
            setQ={setQ}
            selected={selected}
            onSelect={setSelected}
            tripError={tripError}
            onHome={goHome}
            onCheck={check}
            onTrip={(from, to, pt) => trip(from, to, pt, view.data)}
            onRefresh={() => check(lastPlace.current)}
          />
        ) : (
          <Results
            key={`trip-${view.data.from.label}-${view.data.to.label}-${view.data.checked_at}`}
            kind="trip"
            data={view.data}
            selected={selected}
            onSelect={setSelected}
            tripError={tripError}
            onHome={goHome}
            onCheck={check}
            onBack={() => {
              setSelected(null);
              setTripError(null);
              if (view.place) setView({ name: "place", data: view.place });
              else goHome();
            }}
            onTrip={(from, to, pt) => trip(from, to, pt, view.place)}
            pickTime={pickTime}
            onRefresh={() => trip(lastTrip.current!.from, lastTrip.current!.to, pickTime, view.place)}
          />
        )}
      </main>
    </div>
  );
}
