"use client";

import { useCallback, useSyncExternalStore } from "react";
import { toLocalInput } from "./format";

/**
 * Templates: saved checks you run again and again (the commute, the drive to
 * grandma's, the beach on Saturdays). Kept in this browser only (localStorage),
 * no account.
 *
 * A template with a "from" is a trip check; without one it checks the "to" place.
 */
export type Template = {
  id: string;
  name: string;
  from: string;
  to: string;
  /** "HH:MM" departure time of day, or "" to leave now. Trips only. */
  leaveAt: string;
};

const KEY = "rfa-templates";
const EMPTY: Template[] = [];
let cache: { raw: string | null; list: Template[] } = { raw: null, list: EMPTY };
const listeners = new Set<() => void>();

function read(): Template[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (raw === cache.raw) return cache.list;
  let list: Template[] = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      list = parsed
        .filter((t) => t && typeof t.id === "string")
        .map((t) => ({ id: t.id, name: String(t.name ?? ""), from: String(t.from ?? ""), to: String(t.to ?? ""), leaveAt: /^\d\d:\d\d$/.test(t.leaveAt) ? t.leaveAt : "" }));
    }
  } catch {}
  cache = { raw, list };
  return list;
}

function write(list: Template[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function useTemplates() {
  const list = useSyncExternalStore(subscribe, read, () => EMPTY);
  const add = useCallback((t: Omit<Template, "id">) => {
    const id = newId();
    write([...read(), { ...t, id }]);
    return id;
  }, []);
  const update = useCallback((id: string, patch: Partial<Omit<Template, "id">>) => {
    write(read().map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);
  const remove = useCallback((id: string) => write(read().filter((t) => t.id !== id)), []);
  /** Copy a template and place the copy right after it. Returns the new id. */
  const duplicate = useCallback((id: string, name: string) => {
    const list = read();
    const i = list.findIndex((t) => t.id === id);
    if (i < 0) return null;
    const copy = { ...list[i], id: newId(), name };
    write([...list.slice(0, i + 1), copy, ...list.slice(i + 1)]);
    return copy.id;
  }, []);
  return { list, add, update, remove, duplicate };
}

/** The next time the clock reads "HH:MM" (today if still ahead, else tomorrow), as a datetime-local value. */
export function nextLeave(leaveAt: string, now = new Date()): string {
  if (!leaveAt) return "";
  const [h, m] = leaveAt.split(":").map(Number);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() < now.getTime()) d.setDate(d.getDate() + 1);
  return toLocalInput(d);
}

/** "HH:MM" from a datetime-local value, for saving a check as a template. */
export function timeOfDay(local: string): string {
  const m = /T(\d\d:\d\d)/.exec(local);
  return m ? m[1] : "";
}
