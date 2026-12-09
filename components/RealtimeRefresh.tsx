"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { isIdle, refreshDelay } from "@/lib/live-refresh";
import { useStaffT } from "@/components/StaffLang";

type Router = ReturnType<typeof useRouter>;

// ---- Office pages: one reload schedule shared by every RealtimeRefresh on the page (lib/live-refresh.ts) ----
let lastRefreshAt = 0;
let lastActiveAt = Date.now();
let queued: ReturnType<typeof setTimeout> | undefined;
let missed = false; // a change came while hidden or idle: reload once the page is used again
let paused = false;
let router: Router | null = null;
const pauseListeners = new Set<() => void>();
const owners: number[] = []; // the first mounted one shows the "paused" note
let nextId = 0;
let installed = false;

const setPaused = (p: boolean) => {
  if (p === paused) return;
  paused = p;
  pauseListeners.forEach((l) => l());
};
const reloadNow = () => {
  lastRefreshAt = Date.now();
  router?.refresh();
};
/** A change was heard: reload after the delay (one queued reload covers every change until it runs). */
function heard() {
  if (document.hidden || paused) return void (missed = true);
  if (queued) return;
  queued = setTimeout(() => {
    queued = undefined;
    if (document.hidden || paused) return void (missed = true);
    reloadNow();
  }, refreshDelay(Date.now(), lastRefreshAt, Math.random()));
}
/** Someone used the page: unpause, and catch up at once on what was missed. */
function active() {
  lastActiveAt = Date.now();
  if (document.hidden) return;
  setPaused(false);
  if (missed) {
    missed = false;
    reloadNow();
  }
}
function install() {
  if (installed) return;
  installed = true;
  for (const e of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"]) {
    window.addEventListener(e, active, { passive: true });
  }
  document.addEventListener("visibilitychange", () => !document.hidden && active());
  setInterval(() => !document.hidden && isIdle(Date.now(), lastActiveAt) && setPaused(true), 30_000);
}
const subscribePaused = (l: () => void) => (pauseListeners.add(l), () => void pauseListeners.delete(l));

/**
 * Re-renders the page when a row in `table` changes (e.g. a driver marks a job delivered).
 * `filter` limits it to matching rows, e.g. "branch=eq.GP".
 *
 * Office pages (default): reload a random 2–6 s after a change, at most once every 15 s, and not at all
 * while hidden or untouched for 10 minutes (a "paused" note shows; using the page catches up at once).
 *
 * `instant` (the driver's phone): about 1 s after a change, as before. `everyMs` also reloads on a timer
 * and whenever the page is shown again — phones drop their live connection while the screen is off.
 */
export function RealtimeRefresh({ table, filter, everyMs, instant }: { table: string; filter?: string; everyMs?: number; instant?: boolean }) {
  const r = useRouter();
  const t = useStaffT();
  const id = useRef(-1);
  const isPaused = useSyncExternalStore(subscribePaused, () => paused, () => false);

  useEffect(() => {
    if (instant) return;
    router = r;
    install();
    id.current = nextId++;
    owners.push(id.current);
    return () => void owners.splice(owners.indexOf(id.current), 1);
  }, [instant, r]);

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let missedHere = false;
    const refreshInstant = () => {
      if (document.hidden) missedHere = true;
      else r.refresh();
    };
    const onShow = () => {
      if (!document.hidden && (missedHere || everyMs)) {
        missedHere = false;
        r.refresh();
      }
    };

    const channel = supabase
      .channel(`refresh-${table}-${filter ?? "all"}`)
      .on("postgres_changes", { event: "*", schema: "public", table, ...(filter ? { filter } : {}) }, () => {
        if (!instant) return heard();
        clearTimeout(timer);
        timer = setTimeout(refreshInstant, 1000);
      })
      .subscribe();
    if (instant) document.addEventListener("visibilitychange", onShow);
    const tick = instant && everyMs ? setInterval(() => !document.hidden && r.refresh(), everyMs) : undefined;
    return () => {
      clearInterval(tick);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
      supabase.removeChannel(channel);
    };
  }, [table, filter, everyMs, instant, r]);

  if (instant || !isPaused || owners[0] !== id.current) return null;
  return (
    <button
      type="button"
      onClick={active}
      className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg"
    >
      {t.live.paused}
    </button>
  );
}
