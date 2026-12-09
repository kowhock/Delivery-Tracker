"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type TripState = "waiting" | "active" | "finished";

/**
 * One trip on the driver page, folded or open. The driver taps the header to open or fold it at any time.
 * - waiting (an earlier trip isn't finished): folded; opens by itself once the earlier trip is done.
 * - active: open.
 * - finished: folded when the page opens. A trip finished while the driver is on the page stays open,
 *   so they can still send the "delivered" WhatsApp (and, Pengerang, key in KM / back time).
 */
export function TripFold({ state, title, openNote, foldedNote, children }: {
  state: TripState;
  title: string;
  /** Shown on the right while open ("3/5 delivered") and while folded ("Finish trip 1 first · tap to open"). */
  openNote: string;
  foldedNote: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(state === "active");
  const last = useRef(state);
  useEffect(() => {
    if (last.current === "waiting" && state !== "waiting") setOpen(true);
    last.current = state;
  }, [state]);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="space-y-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 pt-2 text-sm font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">
          <span className={`text-slate-400 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>›</span>
          {title}
        </span>
        <span className={`font-normal ${!open && state === "finished" ? "text-emerald-700" : "text-slate-400"}`}>{open ? openNote : foldedNote}</span>
      </summary>
      {children}
    </details>
  );
}
