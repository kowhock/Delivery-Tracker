import type { DoStatus } from "./types";

/** Helpers for the dashboard's month calendar. Dates are YYYY-MM-DD, months YYYY-MM (Malaysia days). */

/** `param` when it is a real YYYY-MM, else the month of `today`. */
export function pickMonth(param: string | undefined, today: string): string {
  if (param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param)) return param;
  return today.slice(0, 7);
}

/** `param` when it is a real date inside `month`, else null. */
export function pickDay(param: string | undefined, month: string): string | null {
  if (!param || !/^\d{4}-\d{2}-\d{2}$/.test(param) || !param.startsWith(month + "-")) return null;
  const d = new Date(param + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === param ? param : null;
}

/** The month before (-1) or after (+1) `month`. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** The weeks (Monday first) covering `month`: each a row of 7 YYYY-MM-DD, spilling into the months around it. */
export function monthGrid(month: string): string[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const start = new Date(first);
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const last = new Date(Date.UTC(y, m, 0)); // last day of the month
  const weeks: string[][] = [];
  const d = new Date(start);
  while (d <= last) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(d.toISOString().slice(0, 10));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

export type DayCounts = Partial<Record<DoStatus, number>> & { total: number };

/** DOs per day and status: { "2026-12-09": { total: 5, assigned: 2, delivered: 3 } }. */
export function countByDay(rows: { delivery_date: string; status: DoStatus }[]): Record<string, DayCounts> {
  const out: Record<string, DayCounts> = {};
  for (const r of rows) {
    const c = (out[r.delivery_date] ??= { total: 0 });
    c[r.status] = (c[r.status] ?? 0) + 1;
    c.total++;
  }
  return out;
}

/** Morning before 12pm, afternoon before 6pm, then evening — by the hour (0–23) in Malaysia. */
export function partOfDay(hour: number): "morning" | "afternoon" | "evening" {
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}
