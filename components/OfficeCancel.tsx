"use client";

import { useState, useTransition } from "react";
import { markDoCancelled, undoDoCancelled } from "@/app/actions";
import { useStaffT } from "@/components/StaffLang";

/**
 * DO popup: "Mark cancelled" for an AutoCount DO the sync missed being cancelled, or Undo once marked.
 * Shown to the DO's own branch and admins (app/actions/deliveries.ts markDoCancelled).
 */
export function OfficeCancel({ doId, doNo, reason, attempts = 0, canEditPoints = false }: {
  doId: string;
  doNo: string;
  reason: string | null;
  /** Failed trips on this DO (delivery_attempts): cancelling then asks whether they keep the driver's points. */
  attempts?: number;
  /** May take those points away (lib/access.ts canEditPoints); others can only keep them. */
  canEditPoints?: boolean;
}) {
  const [why, setWhy] = useState("");
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const t = useStaffT();
  const C = t.officeCancel;

  function run(fn: () => Promise<unknown>) {
    setError(null);
    start(async () => {
      try {
        await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : t.couldntSave);
      }
    });
  }

  if (reason !== null) {
    return (
      <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3">
        <p className="text-rose-800">
          <span className="mr-1.5 rounded bg-rose-600 px-1.5 text-xs font-bold text-white">{C.cancelled}</span>
          {C.by(reason)}
        </p>
        <button type="button" disabled={pending} onClick={() => run(() => undoDoCancelled(doId))} className="btn-secondary py-1.5 text-xs">
          {pending ? C.marking : C.undo}
        </button>
        {error && <p className="text-xs text-rose-600">{error}</p>}
      </div>
    );
  }

  return (
    <details className="rounded-xl border border-slate-200 p-3">
      <summary className="cursor-pointer font-medium text-slate-600">{C.heading}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-slate-500">{C.hint}</p>
        <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={200} placeholder={C.reason} aria-label={C.reason} className="input py-2" />
        {asking ? (
          // The DO was attempted: the driver's failed trips keep their points unless a points editor says otherwise.
          <div role="dialog" aria-label={C.attemptsTitle(attempts)} className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
            <p className="font-medium text-amber-900">{C.attemptsTitle(attempts)}</p>
            <p className="text-xs text-amber-800">{C.attemptsAsk(doNo)}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={() => run(() => markDoCancelled(doId, why, true))} className="btn bg-emerald-600 py-1.5 text-xs text-white hover:bg-emerald-700">
                {pending ? C.marking : C.keepPoints}
              </button>
              <button
                type="button"
                disabled={pending || !canEditPoints}
                title={canEditPoints ? undefined : C.noPointsAccess}
                onClick={() => run(() => markDoCancelled(doId, why, false))}
                className="btn bg-rose-600 py-1.5 text-xs text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {pending ? C.marking : C.losePoints}
              </button>
              <button type="button" disabled={pending} onClick={() => setAsking(false)} className="btn-secondary py-1.5 text-xs">
                {C.back}
              </button>
            </div>
            {!canEditPoints && <p className="text-xs text-amber-800">{C.noPointsAccess}</p>}
          </div>
        ) : (
          <button
            type="button"
            disabled={pending || !why.trim()}
            onClick={() => (attempts > 0 ? setAsking(true) : confirm(C.confirm(doNo)) && run(() => markDoCancelled(doId, why)))}
            className="btn bg-rose-600 py-1.5 text-xs text-white hover:bg-rose-700"
          >
            {pending ? C.marking : C.mark}
          </button>
        )}
        {error && <p className="text-xs text-rose-600">{error}</p>}
      </div>
    </details>
  );
}
