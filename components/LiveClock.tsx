"use client";

import { useEffect, useState } from "react";

/** The dashboard's date and time (hours and minutes) in Malaysia, updated as each minute starts. `initial`: the server's time, so the first paint matches. */
export function LiveClock({ initial, locale }: { initial: string; locale: string }) {
  const [now, setNow] = useState(() => new Date(initial));
  useEffect(() => {
    // Wait for the next minute to start, then tick once a minute.
    let id: ReturnType<typeof setInterval> | undefined;
    const tick = () => setNow(new Date());
    const first = setTimeout(() => {
      tick();
      id = setInterval(tick, 60_000);
    }, 60_000 - (Date.now() % 60_000));
    tick();
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const tz = "Asia/Kuala_Lumpur";
  return (
    <div className="text-right">
      <p className="text-sm text-slate-500">
        {now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone: tz })}
      </p>
      <p className="text-2xl font-semibold tabular-nums tracking-tight" suppressHydrationWarning>
        {now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: tz })}
      </p>
    </div>
  );
}
