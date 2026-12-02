"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { todayMY } from "@/lib/format";
import { isPengerang, parseKm } from "@/lib/pengerang-trip";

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
 * Start delivery on any DO of a Pengerang trip: the lorry leaves the branch. Saves OUT (the first tap only;
 * starting a DO the office added later keeps it), and every DO of the trip not started yet goes out for delivery.
 */
export async function tripOut(date: string, tripNo: number) {
  checkTrip(date, tripNo);
  const { supabase, user } = await pengerangDriver();
  if (date !== todayMY()) throw new Error("You can only start today's trips.");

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
    await supabase.from("status_events").insert(started.map((d) => ({ so_id: d.so_id, do_id: d.id, status: "out_for_delivery", note: `Trip OUT from branch` })));
  }
  revalidatePath("/driver");
  revalidatePath("/deliveries");
  revalidatePath("/trip-form");
}

/**
 * The lorry is back at the branch: saves BACK and the mileage (KM). Only after OUT, and once every
 * DO of the trip is delivered or failed. Not limited to the day, so a trip back after midnight still closes.
 */
export async function tripBack(date: string, tripNo: number, kmText: string) {
  checkTrip(date, tripNo);
  const km = parseKm(kmText);
  const { supabase, user } = await pengerangDriver();

  const { data: run } = await supabase
    .from("trip_runs")
    .select("out_at, back_at")
    .eq("driver_id", user.id)
    .eq("date", date)
    .eq("trip_no", tripNo)
    .maybeSingle();
  if (!run?.out_at) throw new Error("Tap Start delivery for this trip first.");
  if (run.back_at) throw new Error("This trip is already back.");

  const { count } = await supabase
    .from("delivery_orders")
    .select("id", { count: "exact", head: true })
    .eq("driver_id", user.id)
    .eq("delivery_date", date)
    .eq("trip_no", tripNo)
    .eq("cancelled", false)
    .in("status", ["assigned", "out_for_delivery"]);
  if (count) throw new Error("Mark every DO of this trip Delivered or Can't deliver first.");

  const { error } = await supabase
    .from("trip_runs")
    .update({ back_at: new Date().toISOString(), km, updated_at: new Date().toISOString() })
    .eq("driver_id", user.id)
    .eq("date", date)
    .eq("trip_no", tripNo);
  if (error) throw new Error(error.message);
  revalidatePath("/driver");
  revalidatePath("/trip-form");
}
