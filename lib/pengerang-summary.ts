/**
 * Pengerang's summary trip form (SummaryTrip): the trip form for a date range, one row per DO, with
 * materials value, cost (keyed in by the office), gross profit, the lorry meter readings and times of
 * its trip, and the transport charges. See lib/pengerang-trip.ts for how trips are timed.
 */

/** Trip form "driver" value meaning every Pengerang driver on one summary sheet. */
export const ALL_PENGERANG = "all:PR";

type Line = { item_code?: string | null; description: string | null; amount?: number | null };

/** A DO line that is the transport charge ("TRANSPORT CHARGES", item 109000001). */
export const isTransport = (i: Line) => /\bTRANSPORT\s+CHARGES?\b/i.test(i.description ?? "") || i.item_code === "109000001";

/**
 * The DO's transport charges (sum of its transport lines, before tax): "FREE" when it has none (or they're 0),
 * null when a transport line has no amount yet (synced before amounts were saved).
 */
export function transportCharge(items: Line[] | null | undefined): number | "FREE" | null {
  const lines = (items ?? []).filter(isTransport);
  if (lines.some((i) => i.amount == null)) return null;
  const sum = round2(lines.reduce((s, i) => s + Number(i.amount), 0));
  return sum > 0 ? sum : "FREE";
}

/**
 * Materials value: the DO's subtotal (before tax) minus its transport charges. Without the DO subtotal,
 * the non-transport lines are added up instead; null when the amounts aren't known.
 */
export function materialsValue(subtotal: number | null | undefined, items: Line[] | null | undefined): number | null {
  const all = items ?? [];
  const charge = transportCharge(all);
  if (subtotal != null) return charge === null ? null : round2(Number(subtotal) - (charge === "FREE" ? 0 : charge));
  if (!all.length || all.some((i) => i.amount == null)) return null;
  return round2(all.filter((i) => !isTransport(i)).reduce((s, i) => s + Number(i.amount), 0));
}

/** Gross profit = materials value − cost; null until both are known. */
export const grossProfit = (materials: number | null, cost: number | null) => (materials == null || cost == null ? null : round2(materials - cost));

/** Gross profit margin = gross profit ÷ cost × 100; null when there's no cost (instead of #DIV/0!). */
export const grossMargin = (gp: number | null, cost: number | null) => (gp == null || !cost ? null : (gp / cost) * 100);

/** Cost typed by the office: "" = none (null); "RM1,234.50" / "1234.5" → 1234.5. Throws if it isn't a sum of money. */
export function parseCost(raw: string): number | null {
  const s = raw.replace(/^\s*RM/i, "").replace(/[\s,]/g, "");
  if (!s) return null;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) throw new Error("Key in the cost as an amount, e.g. 195.20");
  return Number(s);
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** "RM1,067.50" ("" for null). */
export const fmtRM = (n: number | null | undefined) =>
  n == null ? "" : `${n < 0 ? "-" : ""}RM${Math.abs(n).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "308807.00" — meter readings and mileage with 2 decimals, no thousands separator (as on the sheet). */
export const fmtKm = (n: number | null | undefined) => (n == null ? "" : n.toFixed(2));

/** 9:07am / 1:45pm Malaysia time → "9.07" / "1.45", as written on the sheet. */
export function fmtClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kuala_Lumpur" }).split(":").map(Number);
  return `${h % 12 || 12}.${String(m).padStart(2, "0")}`;
}

/** A recorded trip, for the meter chain: `lorry` = the lorry it went out with (or another key for the same vehicle). */
export type MeterRun = { key: string; lorry: string; back_at: string | null; km: number | null };

/**
 * Lorry meter reading (Out) of each trip: the most recent earlier reading of the same lorry — the KM keyed
 * in when it last came back to the branch, whoever drove it. `before` holds each lorry's last reading
 * before these runs. Trips not back yet (no KM) get an Out but leave no reading for the next one.
 */
export function meterOut(runs: MeterRun[], before: Map<string, number>): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const last = new Map(before);
  const sorted = [...runs].sort((a, b) => (a.back_at ?? "9999").localeCompare(b.back_at ?? "9999"));
  for (const r of sorted) {
    out.set(r.key, last.get(r.lorry) ?? null);
    if (r.back_at && r.km != null) last.set(r.lorry, r.km);
  }
  return out;
}

/** One row of the summary: a DO, with its trip's meter readings and times (shared by the trip's rows). */
export type SummaryRow = {
  id: string;
  date: string;
  customer: string;
  driver: string;
  lorryNo: string;
  location: string;
  doNo: string;
  materials: number | null;
  cost: number | null;
  charges: number | "FREE" | null;
  /** Same value on every row of one trip: those rows share Out / In / Mileage / Time. */
  trip: string;
  meterOut: number | null;
  meterIn: number | null;
  timeOut: string | null; // ISO
  timeIn: string | null;
  canEditCost: boolean;
};

/** How many rows each row's trip cells span: the trip's row count on its first row, 0 on the others. */
export function tripSpans(rows: { trip: string }[]): number[] {
  return rows.map((r, i) => {
    if (i > 0 && rows[i - 1].trip === r.trip) return 0;
    let n = 1;
    while (i + n < rows.length && rows[i + n].trip === r.trip) n++;
    return n;
  });
}
