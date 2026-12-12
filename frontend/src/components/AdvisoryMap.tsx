"use client";

/*
 * MapLibre GL + OpenFreeMap (PRD §13): free vector tiles, no API key.
 * Labels follow the language switcher. The map is supporting only: every
 * marker has a matching card, so markers stay out of the tab order.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import Map, { Layer, Marker, NavigationControl, Source, type MapRef } from "react-map-gl/maplibre";
import type { FeatureCollection } from "geojson";
import { setWorkerUrl } from "maplibre-gl";
import type { Advisory, Geometry, Lang } from "@/lib/contract";
import { hazardPath } from "./icons";
import s from "./AdvisoryMap.module.css";

const STYLE = "https://tiles.openfreemap.org/styles/positron";
// MapLibre 6 loads its worker relative to its own chunk, which bundlers don't serve.
// `npm run copy-map-worker` puts the matching worker file in public/.
setWorkerUrl("/maplibre-gl-worker.mjs");
const SOCAL_BOUNDS: [[number, number], [number, number]] = [[-120.2, 32.5], [-114.4, 35.4]];

type Pos = [number, number];

export type MapProps = {
  mode: "place" | "trip" | "live";
  lang: Lang;
  label: string;
  advisories: Advisory[];
  place?: { lng: number; lat: number } | null;
  route?: Pos[] | null;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Space kept clear of overlays (side panel, search card) when fitting the view. */
  padding?: { top: number; right: number; bottom: number; left: number };
};

function centroid(g: Geometry): Pos | null {
  if (g.type === "Point") return g.coordinates;
  const ring = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates[0][0] : g.coordinates;
  const pts = ring.slice(0, g.type === "LineString" ? ring.length : -1);
  const sum = pts.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0]);
  return [sum[0] / pts.length, sum[1] / pts.length];
}

function allCoords(g: Geometry): Pos[] {
  if (g.type === "Point") return [g.coordinates];
  if (g.type === "LineString") return g.coordinates;
  if (g.type === "Polygon") return g.coordinates.flat();
  return g.coordinates.flat(2);
}

function sevKey(a: Advisory) {
  return a.verification === "reported" ? "reported" : a.severity === "take_action" ? "warn" : "heads";
}

const NO_PAD = { top: 24, right: 24, bottom: 24, left: 24 };

export default function AdvisoryMap({ mode, lang, label, advisories, place, route, selectedId, onSelect, padding = NO_PAD }: MapProps) {
  const { top, right, bottom, left } = padding;
  const ref = useRef<MapRef>(null);

  const areas = useMemo<FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: advisories
        .filter((a) => a.geometry && (a.geometry.type === "Polygon" || a.geometry.type === "MultiPolygon"))
        .map((a) => ({ type: "Feature", id: a.id, properties: { id: a.id, sev: sevKey(a), selected: a.id === selectedId }, geometry: a.geometry as GeoJSON.Geometry })),
    }),
    [advisories, selectedId],
  );

  const routeFc = useMemo<FeatureCollection | null>(
    () => (route ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route } }] } : null),
    [route],
  );

  const fit = useCallback(() => {
    const map = ref.current;
    if (!map) return;
    if (mode === "live") {
      map.fitBounds(SOCAL_BOUNDS, { padding: { top, right, bottom, left }, duration: 400 });
      return;
    }
    const pts: Pos[] = [];
    if (place) pts.push([place.lng, place.lat]);
    if (route) pts.push(...route);
    advisories.forEach((a) => a.geometry && pts.push(...allCoords(a.geometry)));
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: top + 40, right: right + 40, bottom: bottom + 40, left: left + 40 }, maxZoom: 11, duration: 600 });
  }, [mode, place, route, advisories, top, right, bottom, left]);

  const localizeLabels = useCallback(() => {
    const map = ref.current?.getMap();
    if (!map) return;
    const field = lang === "zh" ? ["coalesce", ["get", "name:zh-Hans"], ["get", "name:zh"], ["get", "name"]] : ["coalesce", ["get", `name:${lang}`], ["get", "name:latin"], ["get", "name"]];
    for (const layer of map.getStyle().layers ?? []) {
      if (layer.type === "symbol" && map.getLayoutProperty(layer.id, "text-field")) {
        map.setLayoutProperty(layer.id, "text-field", field as never);
      }
    }
  }, [lang]);

  useEffect(() => {
    fit();
  }, [fit]);

  useEffect(() => {
    if (ref.current?.getMap().isStyleLoaded()) localizeLabels();
  }, [localizeLabels]);

  const markers = advisories
    .map((a) => ({ a, pos: a.geometry ? centroid(a.geometry) : null }))
    .filter((m): m is { a: Advisory; pos: Pos } => !!m.pos);

  return (
    <div className={s.wrap} role="img" aria-label={label}>
      <Map
        ref={ref}
        mapStyle={STYLE}
        initialViewState={{ bounds: SOCAL_BOUNDS, fitBoundsOptions: { padding: 24 } }}
        onLoad={() => {
          // Start the credits collapsed to the ⓘ button (still one tap away) so they don't cover the map.
          ref.current?.getContainer().querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
          localizeLabels();
          fit();
        }}
        attributionControl={{ compact: true }}
        style={{ width: "100%", height: "100%" }}
      >
        <NavigationControl position="bottom-right" showCompass={false} />
        <Source id="areas" type="geojson" data={areas}>
          <Layer
            id="areas-fill"
            type="fill"
            paint={{
              "fill-color": ["match", ["get", "sev"], "warn", "#D2453C", "reported", "#7A858C", "#D98E1F"],
              "fill-opacity": ["case", ["get", "selected"], 0.38, 0.22],
            }}
          />
          <Layer
            id="areas-line"
            type="line"
            paint={{
              "line-color": ["match", ["get", "sev"], "warn", "#B3261E", "reported", "#46545E", "#B26A0E"],
              "line-width": ["case", ["get", "selected"], 3.5, 1.8],
              "line-dasharray": [3, 2],
            }}
          />
        </Source>
        {routeFc ? (
          <Source id="route" type="geojson" data={routeFc}>
            <Layer id="route-casing" type="line" layout={{ "line-cap": "round", "line-join": "round" }} paint={{ "line-color": "#ffffff", "line-width": 9 }} />
            <Layer id="route-line" type="line" layout={{ "line-cap": "round", "line-join": "round" }} paint={{ "line-color": "#1F4E8C", "line-width": 5 }} />
          </Source>
        ) : null}

        {place && mode !== "live" ? (
          <Marker longitude={place.lng} latitude={place.lat} anchor="bottom">
            <svg width="30" height="38" viewBox="-12 -32 24 34" aria-hidden="true">
              <path d="M0 0 C-8 -10 -11 -15 -11 -20 A11 11 0 0 1 11 -20 C11 -15 8 -10 0 0 Z" fill="#1F4E8C" stroke="#fff" strokeWidth="2" />
              <circle cy="-20" r="4" fill="#fff" />
            </svg>
          </Marker>
        ) : null}

        {markers.map(({ a, pos }) => {
          const sel = a.id === selectedId;
          const cls = [s.marker, s[sevKey(a)], sel ? s.sel : "", a.relation === "near_route" ? s.area : ""].join(" ");
          return (
            <Marker key={a.id} longitude={pos[0]} latitude={pos[1]} anchor="center" onClick={(e) => { e.originalEvent.stopPropagation(); onSelect?.(a.id); }}>
              <div className={cls} aria-hidden="true">
                {a.relation === "on_route" && a.route_order ? (
                  <span className={s.n}>{a.route_order}</span>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d={hazardPath(a.type)} />
                  </svg>
                )}
              </div>
            </Marker>
          );
        })}
      </Map>
    </div>
  );
}
