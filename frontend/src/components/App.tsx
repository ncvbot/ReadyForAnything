"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CheckResponse, Depart, ErrorCode, OverviewResponse, Place, TripResponse } from "@/lib/contract";
import { api, ApiError } from "@/lib/api-client";
import { useI18n, type Key } from "@/lib/i18n";
import { Header } from "./Header";
import { Home } from "./Home";
import { Loading } from "./Loading";
import { LiveMap } from "./LiveMap";
import { Results, type DepartChoice } from "./Results";

type View =
  | { name: "home" }
  | { name: "loading"; subject: string; back: View["name"] }
  | { name: "place"; data: CheckResponse }
  | { name: "trip"; data: TripResponse; place: CheckResponse | null }
  | { name: "live" };

const ERR_KEY: Record<ErrorCode, Key> = {
  empty_query: "errEmpty",
  location_not_found: "errNotFound",
  outside_coverage: "errOutside",
  upstream_unavailable: "errUpstream",
  contract_violation: "errContract",
  bad_request: "errEmpty",
};

const MIN_LOADING_MS = 1800; // let the checklist read as progress, not a flash

export function App() {
  const { t, lang } = useI18n();
  const [view, setView] = useState<View>({ name: "home" });
  const [q, setQ] = useState("");
  const [homeError, setHomeError] = useState<{ key: Key; candidates?: Place[] } | null>(null);
  const [tripError, setTripError] = useState<Key | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [depart, setDepart] = useState<DepartChoice>("now");
  const [pickTime, setPickTime] = useState("");
  const lastTrip = useRef<{ from: string; to: string } | null>(null);
  const lastPlace = useRef<string>("");

  // Overview for the home sentence and live map. Re-fetch when the language changes.
  useEffect(() => {
    let live = true;
    api.overview(lang).then((d) => live && setOverview(d)).catch(() => live && setOverview(null));
    return () => {
      live = false;
    };
  }, [lang]);

  // Move focus to the new screen's heading so screen readers announce it (PRD §16).
  useEffect(() => {
    if (view.name === "home") return;
    requestAnimationFrame(() => document.getElementById("page-h1")?.focus({ preventScroll: false }));
    window.scrollTo({ top: 0 });
  }, [view.name]);

  const withMinDelay = async <T,>(p: Promise<T>) => {
    const [r] = await Promise.allSettled([p, new Promise((res) => setTimeout(res, MIN_LOADING_MS))]);
    if (r.status === "rejected") throw r.reason;
    return r.value;
  };

  const check = useCallback(
    async (query: string) => {
      if (!query.trim()) {
        setHomeError({ key: "errEmpty" });
        document.getElementById("q")?.focus();
        return;
      }
      setHomeError(null);
      lastPlace.current = query;
      setView({ name: "loading", subject: query, back: "home" });
      try {
        const data = await withMinDelay(api.check({ location: query, lang }));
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

  const toDepart = (d: DepartChoice, pt: string): Depart => (d === "pick" ? (pt ? new Date(pt).toISOString() : "now") : d);

  const trip = useCallback(
    async (from: string, to: string, d: DepartChoice, pt: string, place: CheckResponse | null) => {
      if (!from.trim()) {
        setTripError("errEmpty");
        return;
      }
      setTripError(null);
      lastTrip.current = { from, to };
      setView({ name: "loading", subject: `${from} → ${to}`, back: place ? "place" : "home" });
      try {
        const data = await withMinDelay(api.trip({ from, to, depart: toDepart(d, pt), nearby_radius_miles: 15, lang }));
        setView({ name: "trip", data, place });
      } catch (e) {
        const body = e instanceof ApiError ? e.body : null;
        setTripError(body ? ERR_KEY[body.error] : "errUpstream");
        if (place) setView({ name: "place", data: place });
        else setView({ name: "home" });
      }
    },
    [lang],
  );

  // Language change on a results screen: re-run so the summaries come back translated.
  const prevLang = useRef(lang);
  useEffect(() => {
    if (prevLang.current === lang) return;
    prevLang.current = lang;
    if (view.name === "place") check(lastPlace.current);
    if (view.name === "trip" && lastTrip.current) trip(lastTrip.current.from, lastTrip.current.to, depart, pickTime, view.place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const goHome = () => {
    setView({ name: "home" });
    setTripError(null);
  };
  const back =
    view.name === "home"
      ? undefined
      : view.name === "trip" && view.place
        ? () => setView({ name: "place", data: view.place! })
        : goHome;

  return (
    <>
      <Header onBack={back} onHome={goHome} />
      {view.name === "home" ? (
        <Home q={q} setQ={setQ} onCheck={check} onLive={() => setView({ name: "live" })} overview={overview} error={homeError} />
      ) : view.name === "loading" ? (
        <Loading subject={view.subject} />
      ) : view.name === "place" ? (
        <Results
          kind="place"
          data={view.data}
          tripError={tripError}
          onTrip={(from) => {
            setDepart("now");
            trip(from, view.data.query.label, "now", "", view.data);
          }}
          onCheckAnother={() => {
            setQ("");
            goHome();
          }}
          onRefresh={() => check(lastPlace.current)}
        />
      ) : view.name === "trip" ? (
        <Results
          kind="trip"
          data={view.data}
          depart={depart}
          pickTime={pickTime}
          onDepart={(d, pt) => {
            setDepart(d);
            if (d === "pick" && !pt) return; // wait for a time
            if (pt) setPickTime(pt);
            trip(lastTrip.current!.from, lastTrip.current!.to, d, pt ?? pickTime, view.place);
          }}
          onCheckAnother={() => {
            setQ("");
            goHome();
          }}
          onRefresh={() => trip(lastTrip.current!.from, lastTrip.current!.to, depart, pickTime, view.place)}
        />
      ) : (
        <LiveMap overview={overview} />
      )}
      {view.name === "loading" ? null : <span className="sr-only" aria-live="polite">{view.name === "home" ? "" : t("appName")}</span>}
    </>
  );
}
