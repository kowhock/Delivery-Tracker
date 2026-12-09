"use client";

import { useEffect, useState } from "react";

/** The dashboard's date and time in Malaysia, ticking each second. `initial`: the server's time, so the first paint matches. */
export function LiveClock({ initial, locale }: { initial: string; locale: string }) {
  const [now, setNow] = useState(() => new Date(initial));
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const tz = "Asia/Kuala_Lumpur";
  return (
    <div className="text-right">
      <p className="text-sm text-slate-500">
        {now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone: tz })}
      </p>
      <p className="text-2xl font-semibold tabular-nums tracking-tight" suppressHydrationWarning>
        {now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: tz })}
      </p>
    </div>
  );
}
