"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Logo } from "./icons";
import v from "./views.module.css";
import s from "./Shell.module.css";

/*
 * Timed checklist (PRD §12, v1 decision). Steps tick on a timer; the last
 * one keeps spinning until the response arrives and this screen unmounts.
 * Upgrade path: drive `step` from streamed progress events instead.
 */
export function Loading({ subject }: { subject: string }) {
  const { t } = useI18n();
  const steps = [
    { label: t("srcWeather"), agency: "National Weather Service" },
    { label: t("srcFire"), agency: "CAL FIRE" },
    { label: t("srcQuake"), agency: "USGS" },
    { label: t("srcRoads"), agency: "Caltrans" },
    { label: t("srcNews"), agency: "" },
  ];
  const [step, setStep] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setStep((n) => Math.min(n + 1, steps.length - 1)), 420);
    const slowId = setTimeout(() => setSlow(true), 6000);
    return () => {
      clearInterval(id);
      clearTimeout(slowId);
    };
  }, [steps.length]);

  return (
    <div className={s.center}>
      <div className={`rise ${s.loadCard}`} role="status">
        <div className={v.loadHead}>
          <span className="breathe" style={{ animation: "breathe 1.8s ease-in-out infinite", display: "flex" }}>
            <Logo size={44} />
          </span>
          <div>
            <h1 id="page-h1" tabIndex={-1} className={s.loadTitle}>{t("loadingTitle")}</h1>
            <p className="muted">{subject}</p>
          </div>
        </div>
        <ul className={v.checklist}>
          {steps.map((st, i) => (
            <li key={st.label} className={v.checkItem} style={{ opacity: i > step ? 0.55 : 1 }}>
              {i < step ? (
                <span className={`rise ${v.tick}`}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                </span>
              ) : i === step ? (
                <span className={`spin ${v.spinner}`} />
              ) : (
                <span className={v.pending} />
              )}
              <span className={v.checkText}>
                <span className={v.checkLabel}>{st.label}</span>
                {st.agency ? <span className="muted">{st.agency}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        <p className="sr-only" aria-live="polite">{step > 0 ? t("stepDone", { step: steps[step - 1].label }) : ""}</p>
        {slow ? <p className="muted">{t("loadingSlow")}</p> : null}
      </div>
    </div>
  );
}
