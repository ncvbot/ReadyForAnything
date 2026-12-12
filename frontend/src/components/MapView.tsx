"use client";

import dynamic from "next/dynamic";
import type { MapProps } from "./AdvisoryMap";
import s from "./AdvisoryMap.module.css";

// The map library is ~220 KB; load it after the text (PRD §12) and show a shell meanwhile.
const AdvisoryMap = dynamic(() => import("./AdvisoryMap"), {
  ssr: false,
  loading: () => <div className={s.shell} />,
});

export function MapView(props: MapProps) {
  return <AdvisoryMap {...props} />;
}
