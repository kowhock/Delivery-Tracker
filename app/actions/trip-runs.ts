"use server";

import { revalidatePath } from "next/cache";
import { getSession, requireStaff } from "@/lib/auth";
import { canPlan } from "@/lib/branches";
import { parseCost } from "@/lib/pengerang-summary";
import { todayMY } from "@/lib/format";
import { isPengerang, kmWarning, parseKm } from "@/lib/pengerang-trip";
import { startedTimes } from "@/lib/delivery-times";

// ---------- Pengerang trip clock (driver app) -------------------------
// OUT / BACK / KM are per trip and shared by its DOs (lib/pengerang-trip.ts). Recorded for the
// signed-in driver's own trips; trip_runs' policies keep them to their own rows.

async function pengerangDriver() {
  const s = await getSession();
  if (!isPengerang(s.profile.branch)) throw new Error("Trip OUT / BACK is only for Pengerang drivers.");
  return s;
}

function checkTrip(date: string, tripNo: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(tripNo) || tripNo < 1) throw new Error("Invalid trip");
}

/**
 * Start delivery on a DO of a Pengerang trip: the lorry leaves the branch. Works on the DO's trip as saved
 * now (not what an out-of-date screen shows), saves OUT (the first tap only; starting a DO the office added
 * later keeps it), and every DO of that trip not started yet goes out for delivery.
 */
export async function tripOut(doId: string) {
  const { supabase, user } = await pengerangDriver();
  const { data: d } = await supabase.from("delivery_orders").select("delivery_date, trip_no, status, cancelled").eq("id", doId).eq("driver_id", user.id).maybeSingle();
  if (!d || d.cancelled) throw new Error("This DO isn't yours any more. Pull down to refresh.");
  if (d.delivery_date !== todayMY()) throw new Error("You can only start today's trips.");
  const date: string = d.delivery_date;
  const tripNo: number = d.trip_no;

  const { error } = await supabase
    .from("trip_runs")
    .upsert({ driver_id: user.id, date, trip_no: tripNo, out_at: new Date().toISOString() }, { onConflict: "driver_id,date,trip_no", ignoreDuplicates: true });
  if (error) throw new Error(error.message);

  const { data: started, error: e2 } = await supabase
    .from("delivery_orders")
    .update({ status: "out_for_delivery", failed_reason: null })
    .eq("driver_id", user.id)
    .eq("delivery_date", date)
    .eq("trip_no", tripNo)
    .eq("status", "assigned")
    .eq("cancelled", false)
    .select("id, so_id");
  if (e2) throw new Error(e2.message);
  if (started?.length) {
    await supabase.from("status_events").insert(started.map((x) => ({ so_id: x.so_id, do_id: x.id, status: "out_for_delivery", note: `Trip OUT from branch` })));
  }
  revalidatePath("/driver");
  revalidatePath("/deliveries");
  revalidatePath("/trip-form");
}

/**
 * The lorry is back at the branch: saves BACK and the mileage (KM). Only for a trip with DOs, all of them
 * delivered or failed. A trip whose DOs the office moved in after they started (so it has no OUT of its own)
 * takes OUT from when its first DO started. Not limited to the day, so a trip back after midnight still closes.
 *
 * A KM lower than this lorry's last reading, or more than MAX_TRIP_KM above it, is only saved with
 * `confirmed`; until then the warning is returned for the driver to check.
 */
export async function tripBack(date: string, tripNo: number, kmText: string, confirmed = false): Promise<{ confirm: string } | void> {
  checkTrip(date, tripNo);
  const km = parseKm(kmText);
  const { supabase, user } = await pengerangDriver();

  const { data: dos } = await supabase
    .from("delivery_orders")
    .select("id, status")
    .eq("driver_id", user.id)
    .eq("delivery_date", date)
    .eq("trip_no", tripNo)
    .eq("cancelled", false);
  if (!dos?.length) throw new Error("This trip has no DOs any more (the office moved them). Pull down to refresh.");
  if (dos.some((x) => x.status === "assigned" || x.status === "out_for_delivery")) throw new Error("Mark every DO of this trip Delivered or Can't deliver first.");

  const { data: run } = await supabase
    .from("trip_runs")
    .select("out_at, back_at, lorry_id")
    .eq("driver_id", user.id)
    .eq("date", date)
    .eq("trip_no", tripNo)
    .maybeSingle();
  if (run?.back_at) throw new Error("This trip is already back.");

  if (!confirmed) {
    // The lorry's last reading this driver keyed in (drivers only read their own trips).
    let q = supabase.from("trip_runs").select("km").eq("driver_id", user.id).not("km", "is", null).not("back_at", "is", null).order("back_at", { ascending: false }).limit(1);
    if (run?.lorry_id) q = q.eq("lorry_id", run.lorry_id);
    const { data: last } = await q.maybeSingle();
    const warning = kmWarning(km, last?.km ?? null);
    if (warning) return { confirm: warning };
  }

  const now = new Date().toISOString();
  if (run) {
    const { error } = await supabase.from("trip_runs").update({ back_at: now, km, updated_at: now }).eq("driver_id", user.id).eq("date", date).eq("trip_no", tripNo);
    if (error) throw new Error(error.message);
  } else {
    const started = [...(await startedTimes(supabase, dos.map((x) => x.id))).values()].sort()[0] ?? null;
    const { error } = await supabase.from("trip_runs").insert({ driver_id: user.id, date, trip_no: tripNo, out_at: started, back_at: now, km });
    if (error) throw new Error(error.message);
  }
  revalidatePath("/driver");
  revalidatePath("/trip-form");
}

// ---------- Pengerang summary trip form (office) -----------------------

/**
 * The cost of a DO, keyed in on the Pengerang summary form ("" clears it). Only staff of the DO's
 * delivering branch (or with no branch). Returns what was saved, so the box shows it tidied.
 */
export async function setDoCost(doId: string, raw: string): Promise<number | null> {
  const { supabase, profile } = await requireStaff();
  const cost = parseCost(raw);
  const { data: d } = await supabase.from("delivery_orders").select("branch").eq("id", doId).single();
  if (!d) throw new Error("DO not found");
  if (!canPlan(profile.branch, d.branch)) throw new Error(`Only ${d.branch} branch can key in this DO's cost.`);
  const { error } = await supabase.from("delivery_orders").update({ cost }).eq("id", doId);
  if (error) throw new Error(error.message);
  return cost;
}
