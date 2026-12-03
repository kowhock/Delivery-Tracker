"use client";

import { useState, useTransition } from "react";
import { tripBack } from "@/app/actions";
import { DICT, type Lang } from "@/lib/i18n";

/**
 * Pengerang only (lib/pengerang-trip.ts): shown under a trip once it has started (Start delivery on any of
 * its DOs starts them all, or the office moved DOs already out into it). When every DO is delivered or failed, the driver keys in the lorry's mileage
 * and taps Time back to branch — one KM and one back time for the whole trip.
 *
 * `out` / `back`: the times already recorded ("10:14am"), or "".
 */
export function TripClock({ date, tripNo, out, back, km, allFinished, lang }: {
  date: string; tripNo: number; out: string; back: string; km: number | null; allFinished: boolean; lang: Lang;
}) {
  const t = DICT[lang];
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [kmText, setKmText] = useState("");

  return (
    <div className="card space-y-2 border-sky-200 bg-sky-50/60 p-3">
      <p className="flex flex-wrap gap-x-3 text-sm font-medium text-sky-900">
        {out && <span>🚚 {t.outAt(out)}</span>}
        {back && <span>🏠 {t.backAt(back)}</span>}
        {km != null && <span>{t.kmValue(km)}</span>}
      </p>

      {!back && (allFinished ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              try {
                // A KM that looks wrong next to the lorry's last reading: the driver checks it first.
                const r = await tripBack(date, tripNo, kmText);
                if (r?.confirm && confirm(r.confirm)) await tripBack(date, tripNo, kmText, true);
              } catch (err) {
                setError(err instanceof Error ? err.message : t.somethingWrong);
              }
            });
          }}
        >
          <label className="block text-sm font-medium text-slate-700">
            {t.kmLabel}
            <input
              value={kmText}
              onChange={(e) => setKmText(e.target.value)}
              inputMode="numeric"
              pattern="[0-9 ,]*"
              required
              placeholder="7353472"
              className="input mt-1 text-lg tabular-nums"
            />
          </label>
          <button disabled={pending || !kmText.trim()} className="btn-kh w-full py-3.5 text-base">
            {pending ? "…" : t.tripBack}
          </button>
        </form>
      ) : (
        <p className="text-sm text-sky-800">{t.finishTripFirst}</p>
      ))}

      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  );
}
