import type { SupabaseClient } from "@supabase/supabase-js";
import { failedAttempts } from "@/lib/attempts";
import { canPlan } from "@/lib/branches";
import { fmtTime, mapAddress } from "@/lib/format";
import { cementBags, tripRows, type PrTripLine, type PrTripRow, type TripRun } from "@/lib/pengerang-trip";
import { materialsValue, meterOut, transportCharge, type MeterRun, type SummaryRow } from "@/lib/pengerang-summary";
export type { SummaryRow };
import { lorryLabel, type Lorry } from "@/lib/types";

// Reads for Pengerang's two trip forms: the daily form (dailytripform02) and the summary (SummaryTrip).

/**
 * One Pengerang driver's day: every DO given to them that day (not cancelled) by trip, stop by stop,
 * plus failed attempts of DOs since sent out again, each trip with its OUT / BACK / KM (trip_runs).
 */
export async function pengerangDay(supabase: SupabaseClient, driverId: string, date: string): Promise<{ rows: PrTripRow[]; lorry: string }> {
  type Row = { id: string; do_no: string; debtor_code: string | null; customer_name: string; address: string | null; map_address: string | null; trip_no: number; status: string; failed_reason: string | null; lorry_id: string | null; do_items: { description: string | null; uom: string | null; qty: number }[] };
  const { data } = await supabase
    .from("delivery_orders")
    .select("id, do_no, debtor_code, customer_name, address, map_address, trip_no, status, failed_reason, lorry_id, do_items(description, uom, qty)")
    .eq("driver_id", driverId)
    .eq("delivery_date", date)
    .eq("cancelled", false)
    .in("status", ["assigned", "out_for_delivery", "delivered", "failed"])
    .order("trip_no")
    .order("trip_seq")
    .order("created_at");
  const dos = (data ?? []) as Row[];
  // Failed here, then given out again (another trip, day or driver): still a stop of the trip it failed in.
  const moved = (await failedAttempts(supabase, [driverId], date, date)).filter((a) => !dos.some((d) => d.id === a.do_id));
  const { data: movedDos } = moved.length
    ? await supabase.from("delivery_orders").select("id, debtor_code").in("id", [...new Set(moved.map((a) => a.do_id))])
    : { data: [] };
  const debtorOf = new Map((movedDos ?? []).map((d) => [d.id, d.debtor_code as string | null]));

  // Failed DOs brought the cement back: no CEMENT OUT for them.
  const lines: (PrTripLine & { tripNo: number })[] = [
    ...dos.map((d) => ({
      tripNo: d.trip_no,
      id: d.id,
      debtor: d.debtor_code || d.customer_name,
      doNo: d.do_no,
      location: mapAddress(d) || d.customer_name,
      cement: d.status === "failed" ? null : cementBags(d.do_items) || null,
      failed: d.status === "failed" ? d.failed_reason || "Failed" : undefined,
    })),
    ...moved.map((a) => ({
      tripNo: a.trip_no,
      id: a.id,
      debtor: debtorOf.get(a.do_id) || a.customer_name,
      doNo: a.do_no,
      location: mapAddress(a) || a.customer_name,
      cement: null,
      failed: a.failed_reason || "Failed",
    })),
  ];

  const { data: runRows } = await supabase.from("trip_runs").select("trip_no, out_at, back_at, km").eq("driver_id", driverId).eq("date", date);
  const rows = tripRows(lines, (runRows ?? []) as TripRun[], fmtTime);

  // Lorry: the one(s) the DOs were delivered with, else the driver's lorry now.
  const lorryIds = [...new Set([...dos.map((d) => d.lorry_id), ...moved.map((a) => a.lorry_id)].filter((x): x is string => !!x))];
  const { data: lorryRows } = await supabase
    .from("lorries")
    .select("id, lorry_no, plate_no, driver_id")
    .or(`driver_id.eq.${driverId}${lorryIds.length ? `,id.in.(${lorryIds.join(",")})` : ""}`);
  const lorries = (lorryRows ?? []) as Pick<Lorry, "id" | "lorry_no" | "plate_no" | "driver_id">[];
  const used = lorries.filter((l) => lorryIds.includes(l.id));
  const lorry = (used.length ? used : lorries.filter((l) => l.driver_id === driverId)).map(lorryLabel).join(", ");
  return { rows, lorry };
}


type Run = { driver_id: string; date: string; trip_no: number; out_at: string | null; back_at: string | null; km: number | null; lorry_id: string | null };
const tripKey = (r: { driver_id: string | null; date: string; trip_no: number }) => `${r.driver_id}|${r.date}|${r.trip_no}`;

/** Every page of a query (Supabase returns 1000 rows at most per request). */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await page(i, i + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

/**
 * The summary for these drivers from `from` to `to`: every DO given to them on those days (not cancelled,
 * not failed), by date, driver, trip and stop. Lorry meter reading Out is that lorry's previous reading
 * (lib/pengerang-summary.ts meterOut), In is the KM keyed in at Time back to branch.
 */
export async function pengerangSummary(
  supabase: SupabaseClient,
  drivers: { id: string; full_name: string }[],
  from: string,
  to: string,
  userBranch: string | null,
): Promise<SummaryRow[]> {
  const ids = drivers.map((d) => d.id);
  if (!ids.length) return [];
  type Do = { id: string; do_no: string; customer_name: string; address: string | null; map_address: string | null; driver_id: string; delivery_date: string; trip_no: number; trip_seq: number; subtotal: number | null; cost: number | null; lorry_id: string | null; branch: string | null; do_items: { item_code: string; description: string | null; amount: number | null }[] };
  const dos = await all<Do>((a, b) =>
    supabase
      .from("delivery_orders")
      .select("id, do_no, customer_name, address, map_address, driver_id, delivery_date, trip_no, trip_seq, subtotal, cost, lorry_id, branch, do_items(item_code, description, amount)")
      .in("driver_id", ids)
      .gte("delivery_date", from)
      .lte("delivery_date", to)
      .eq("cancelled", false)
      .in("status", ["assigned", "out_for_delivery", "delivered"])
      .order("delivery_date")
      .order("id")
      .range(a, b),
  );
  const runs = await all<Run>((a, b) =>
    supabase.from("trip_runs").select("driver_id, date, trip_no, out_at, back_at, km, lorry_id").in("driver_id", ids).gte("date", from).lte("date", to).order("date").order("trip_no").range(a, b),
  );

  // The meter chain follows the lorry, whoever drove it: also its other drivers' trips on these days,
  // and its last reading before them.
  const lorryIds = [...new Set(runs.map((r) => r.lorry_id).filter((x): x is string => !!x))];
  const others = lorryIds.length
    ? await all<Run>((a, b) =>
        supabase.from("trip_runs").select("driver_id, date, trip_no, out_at, back_at, km, lorry_id").in("lorry_id", lorryIds).gte("date", from).lte("date", to).order("date").range(a, b),
      )
    : [];
  const before = new Map<string, number>();
  await Promise.all(
    lorryIds.map(async (id) => {
      const { data } = await supabase
        .from("trip_runs")
        .select("km")
        .eq("lorry_id", id)
        .lt("date", from)
        .not("km", "is", null)
        .not("back_at", "is", null)
        .order("back_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data?.km != null) before.set(id, data.km);
    }),
  );
  const chain = new Map<string, Run>();
  for (const r of [...runs, ...others]) chain.set(tripKey(r), r);
  const out = meterOut(
    [...chain.values()].map((r): MeterRun => ({ key: tripKey(r), lorry: r.lorry_id ?? `driver:${r.driver_id}`, back_at: r.back_at, km: r.km })),
    before,
  );
  const runOf = new Map(runs.map((r) => [tripKey(r), r]));

  // Lorry no.: the one the DO was delivered with, else the trip's, else the driver's lorry now.
  const doLorries = [...new Set([...dos.map((d) => d.lorry_id), ...lorryIds].filter((x): x is string => !!x))];
  const { data: lorryRows } = await supabase
    .from("lorries")
    .select("id, lorry_no, driver_id")
    .or(`driver_id.in.(${ids.join(",")})${doLorries.length ? `,id.in.(${doLorries.join(",")})` : ""}`);
  const lorries = (lorryRows ?? []) as Pick<Lorry, "id" | "lorry_no" | "driver_id">[];
  const lorryNo = (id: string | null | undefined) => lorries.find((l) => l.id === id)?.lorry_no;
  const nameOf = new Map(drivers.map((d) => [d.id, d.full_name]));

  return dos
    .sort((a, b) =>
      a.delivery_date.localeCompare(b.delivery_date) ||
      (nameOf.get(a.driver_id) ?? "").localeCompare(nameOf.get(b.driver_id) ?? "") ||
      a.driver_id.localeCompare(b.driver_id) ||
      a.trip_no - b.trip_no ||
      a.trip_seq - b.trip_seq,
    )
    .map((d) => {
      const trip = tripKey({ driver_id: d.driver_id, date: d.delivery_date, trip_no: d.trip_no });
      const run = runOf.get(trip);
      return {
        id: d.id,
        date: d.delivery_date,
        customer: d.customer_name,
        driver: nameOf.get(d.driver_id) ?? "",
        lorryNo: lorryNo(d.lorry_id) ?? lorryNo(run?.lorry_id) ?? lorries.find((l) => l.driver_id === d.driver_id)?.lorry_no ?? "",
        location: mapAddress(d) || "",
        doNo: d.do_no,
        materials: materialsValue(d.subtotal, d.do_items),
        cost: d.cost == null ? null : Number(d.cost),
        charges: transportCharge(d.do_items),
        trip,
        meterOut: run ? out.get(trip) ?? null : null,
        meterIn: run?.back_at ? run.km : null,
        timeOut: run?.out_at ?? null,
        timeIn: run?.back_at ?? null,
        canEditCost: canPlan(userBranch, d.branch),
      };
    });
}
