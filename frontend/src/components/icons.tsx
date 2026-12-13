import type { HazardType, Severity } from "@/lib/contract";

/*
 * Stroke icons, one weight. Hazard shapes follow familiar agency symbols
 * (flame, waves over a house, cracked ground…). PRD §11: swap these for the
 * UN OCHA Humanitarian Icons in the real build.
 */
const HAZARD: Record<HazardType, string> = {
  wildfire: "M12 3c.8 3 5 5.2 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.6.1 1.7.8 2.8 1.8 3.1C11 9 10.6 6 12 3z",
  fire_weather: "M12 3c.8 3 5 5.2 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.6.1 1.7.8 2.8 1.8 3.1C11 9 10.6 6 12 3z",
  flood: "M4 11l8-6 8 6M6.5 9.5V14M17.5 9.5V14M2 18c1.7 0 1.7-1.2 3.3-1.2S7 18 8.7 18s1.7-1.2 3.3-1.2 1.7 1.2 3.3 1.2 1.7-1.2 3.4-1.2S20.3 18 22 18",
  debris_flow: "M3 20h18M4 20l6-10 3 4 2-3 5 9M8 16l2 1M13 17l1.5.5",
  earthquake: "M3 20h18M3 12h4l2-5 3 10 3-7 2 2h4",
  heat: "M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0zM12 11v6",
  wind: "M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7",
  winter_storm: "M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9M9.5 4.5 12 6l2.5-1.5M9.5 19.5 12 18l2.5 1.5",
  tsunami: "M2 18c3 0 4-2 7-2s4 2 7 2 4-2 6-2M3 13c1-5 5-8 10-8 2 0 3.5.5 4.5 1.5-3 0-5.5 2-5.5 5",
  high_surf: "M2 16c2.5 0 3-3 6-3s3.5 3 6 3 3.5-3 6-3M2 20c2.5 0 3-2 6-2s3.5 2 6 2 3.5-2 6-2M8 13c0-4 3-7 7-7 1.5 0 2.5.5 3 1-2 0-4 1.5-4 4",
  smoke: "M4 15a3 3 0 0 1 3-3 4 4 0 0 1 7.5-1.5A3.5 3.5 0 1 1 17 17H7a3 3 0 0 1-3-2zM6 21h12",
  dust: "M4 18h16M6 14h7M15 14h3M3 10h4M10 10h8M7 6h3M13 6h5",
  other: "M12 3.5 22 20.5H2L12 3.5zM12 10v4.5M12 17.5h.01",
};

const UI = {
  heads: "M12 3.5 22 20.5H2L12 3.5zM12 10v4.5M12 17.5h.01",
  warn: "M8.2 2.5h7.6l5.7 5.7v7.6l-5.7 5.7H8.2l-5.7-5.7V8.2zM12 7.5v5.5M12 16.5h.01",
  clear: "M5 12.5l4.5 4.5L19 7.5",
  reported: "M4 5h16v11H8l-4 4V5zM9 10h6",
  seal: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3zM9 12l2 2 4-4",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  back: "M15 5l-7 7 7 7",
  chevronRight: "M9 6l6 6-6 6",
  chevronDown: "M6 9l6 6 6-6",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
  map: "M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4zM9 4v13.5M15 6.5V20",
  route: "M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5 14V9a3 3 0 0 1 3-3h3M19 8v7a3 3 0 0 1-3 3h-3",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  alertCircle: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01",
  close: "M6 6l12 12M18 6 6 18",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  swap: "M7 4v16M7 4 3.5 7.5M7 4l3.5 3.5M17 20V4M17 20l-3.5-3.5M17 20l3.5-3.5",
  plus: "M12 5v14M5 12h14",
  copy: "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3",
  bookmark: "M6 3h12v18l-6-4-6 4V3z",
  pin: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
} as const;

export type UiIcon = keyof typeof UI;

export function Icon({ name, size = 24, stroke = 2, className, style }: { name: UiIcon; size?: number; stroke?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={{ flexShrink: 0, ...style }}>
      <path d={UI[name]} />
    </svg>
  );
}

export function HazardIcon({ type, size = 28 }: { type: HazardType; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d={HAZARD[type] ?? HAZARD.other} />
    </svg>
  );
}

export function hazardPath(type: HazardType) {
  return HAZARD[type] ?? HAZARD.other;
}

export function statusIcon(kind: "clear" | Severity | "reported"): UiIcon {
  return kind === "take_action" ? "warn" : kind === "heads_up" ? "heads" : kind;
}

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="23" cy="9" r="5" fill="#F2B544" />
      <path d="M4 17 L14.5 8.5 L25 17 V27 H4 Z" fill="#1F4E8C" />
      <path d="M10.5 19.5 q4 3 8 0" stroke="#FFFFFF" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  );
}
