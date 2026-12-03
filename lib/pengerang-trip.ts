import { userBranches } from "./branches";

/**
 * Pengerang's daily trip form (dailytripform02) and its trip clock.
 *
 * Other branches time each DO (time in = Start, time back = Delivered). Pengerang times each trip:
 * the driver taps OUT when the lorry leaves the branch (every DO of that trip goes out for delivery),
 * delivers each DO as usual (photo + WhatsApp), then keys in the lorry's mileage (KM) and taps BACK on
 * arriving at the branch. All DOs of one trip share its out / back / KM (trip_runs in supabase/schema.sql).
 */
export const PENGERANG = "PR";

/** A driver (or form) of Pengerang: their profiles.branch includes PR. */
export const isPengerang = (branch: string | null | undefined) => userBranches(branch).includes(PENGERANG);

/** Printed at the top of the Pengerang daily trip form. */
export const PENGERANG_COMPANY = "KOW HOCK BUILDING MATERIAL (PENGERANG) SDN BHD";

/** Numbered rows on the paper form (one per trip); more trips than this just add rows. */
export const PENGERANG_ROWS = 17;

/** Lorry checks printed on the form, left blank for the driver to circle by hand. */
export const PENGERANG_CHECKS = [
  { no: 1, item: "DIESEL LEVEL", scale: "FULL, HALF, DOWN" },
  { no: 2, item: "BATTERY WATER", scale: "FULL, HALF, DOWN" },
  { no: 3, item: "WATER TANK", scale: "FULL, HALF, DOWN" },
  { no: 4, item: "BREAK OIL", scale: "FULL, HALF, DOWN" },
  { no: 5, item: "WATER TANK", scale: "FULL, HALF, DOWN" },
] as const;
export const PENGERANG_TYRES = [
  { no: 6, item: "TAYAR DEPAN", sides: ["LEFT/ RIGHT"] },
  { no: 7, item: "TAYAR BELAKANG", sides: ["LEFT OUT", "LEFT INSIDE", "RIGHT OUT", "RIGHT INSIDE"] },
] as const;

/** Units AutoCount uses for a bag of cement. */
const BAG_UOMS = new Set(["BAG", "BAGS", "BG", "BG50"]);

/**
 * Bags of cement on a DO's item lines: lines named CEMENT sold by the bag ("CEMENT (50KG/BAG)", UOM BAG).
 * Not cement bricks / pillars / pails (sold in NOS / PCS), nor white cement sold by the KG.
 */
export function cementBags(items: { description: string | null; uom: string | null; qty: number }[] | null | undefined): number {
  return (items ?? [])
    .filter((i) => /\bCEMENT\b/i.test(i.description ?? "") && !/\b(BRICK|PILLAR|PAIL)\b/i.test(i.description ?? "") && BAG_UOMS.has((i.uom ?? "").trim().toUpperCase()))
    .reduce((s, i) => s + Number(i.qty || 0), 0);
}

/** The lorry's mileage typed by the driver: digits only (spaces / commas allowed), else an error. */
export function parseKm(raw: string): number {
  const s = raw.replace(/[\s,]/g, "");
  if (!/^\d{1,8}$/.test(s)) throw new Error("Key in the lorry's mileage (KM), numbers only.");
  return Number(s);
}

/** More than this between two readings of one lorry is surely a typing mistake (Pengerang trips are short). */
export const MAX_TRIP_KM = 1000;

/**
 * Why a KM reading looks wrong next to the lorry's last one (`last`), or null when it looks fine:
 * lower than last time, or more than MAX_TRIP_KM higher. In English and Malay, for the driver to check.
 */
export function kmWarning(km: number, last: number | null): string | null {
  if (last == null) return null;
  const f = (n: number) => n.toLocaleString("en-MY");
  if (km < last) return `KM ${f(km)} is lower than this lorry's last reading (${f(last)}). Is it correct?\nKM ${f(km)} lebih rendah daripada bacaan lori yang lepas (${f(last)}). Betul?`;
  if (km - last > MAX_TRIP_KM) return `KM ${f(km)} is ${f(km - last)} km more than this lorry's last reading (${f(last)}). Is it correct?\nKM ${f(km)} lebih ${f(km - last)} km daripada bacaan lori yang lepas (${f(last)}). Betul?`;
  return null;
}

export type TripRun = { trip_no: number; out_at: string | null; back_at: string | null; km: number | null };

/** One DO line inside a trip row of the form. */
export type PrTripLine = { id: string; debtor: string; doNo: string; location: string; cement: number | null; failed?: string };
/** One numbered row of the form: a trip, its DOs stacked, sharing out / back / KM. */
export type PrTripRow = { tripNo: number; lines: PrTripLine[]; out: string; back: string; km: string };

/**
 * Groups the day's DO lines into trip rows (trip order, then the order given), each with its trip's
 * out / back / KM. Trips with a clock but no DOs left (all moved away) still show, so times aren't lost.
 */
export function tripRows(
  lines: (PrTripLine & { tripNo: number })[],
  runs: TripRun[],
  time: (iso: string | null) => string,
): PrTripRow[] {
  const nos = [...new Set([...lines.map((l) => l.tripNo), ...runs.filter((r) => r.out_at || r.back_at || r.km != null).map((r) => r.trip_no)])].sort((a, b) => a - b);
  return nos.map((tripNo) => {
    const run = runs.find((r) => r.trip_no === tripNo);
    return {
      tripNo,
      lines: lines.filter((l) => l.tripNo === tripNo).map(({ tripNo: _, ...l }) => l),
      out: time(run?.out_at ?? null),
      back: time(run?.back_at ?? null),
      km: run?.km != null ? String(run.km) : "",
    };
  });
}
