import { getSession } from "@/lib/auth";
import { fmtDate, fmtTime, todayMY } from "@/lib/format";
import type { DeliveryOrder } from "@/lib/types";
import { JobCard } from "@/components/JobCard";
import { CommissionBar } from "@/components/CommissionBar";
import { dayTotals, pointsVisible, withTripPoints } from "@/lib/commission";
import { attemptEarns, attemptPoints, failedAttempts } from "@/lib/attempts";
import { driverSeesPoints } from "@/lib/branches";
import { pointsOffBranches } from "@/lib/geo";
import { signOut } from "../actions";
import Link from "next/link";
import { cookies } from "next/headers";
import { DICT, LANG_COOKIE, toLang } from "@/lib/i18n";
import { DoBadge } from "@/components/StatusBadge";
import { mapAddress } from "@/lib/format";
import { LangToggle } from "@/components/LangToggle";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { TripClock } from "@/components/TripClock";
import { TripFold, type TripState } from "@/components/TripFold";
import { isPengerang, type TripRun } from "@/lib/pengerang-trip";

/** YYYY-MM-DD moved by `days`. */
function shiftDate(d: string, days: number): string {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
}

export default async function DriverPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { supabase, user, profile } = await getSession();
  const today = todayMY();
  const sp = await searchParams;
  // Always opens on today; the driver can pick another day to look back.
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const isToday = date === today;
  const lang = toLang((await cookies()).get(LANG_COOKIE)?.value);
  const t = DICT[lang];
  const day_ = (d: string) => fmtDate(d, t.locale);
  // Header only: "20 Oct", no year.
  const dayMonth = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString(t.locale, { day: "numeric", month: "short", timeZone: "UTC" });

  // Branch with points off (Admin access → Points per branch): no commission bar or ⭐ points at all.
  // If branch_settings can't be read (upgrade.sql not run yet), points show as before.
  const showPoints = driverSeesPoints(profile.branch, await pointsOffBranches(supabase));

  // Commission counts this driver's DOs assigned to the day (delivery_date), like the trip form.
  // Any read below that fails (e.g. the database is busy: 504) shows "couldn't load" instead of a day
  // with 0 delivered / 0 points, which would look like the driver's commission was gone.
  const loadErrors: string[] = [];
  const { data: deliveredRows, error: deliveredErr } = await supabase
    .from("delivery_orders")
    .select("id, driver_id, delivery_date, trip_no, delivered_at, points, points_manual")
    .eq("driver_id", user.id)
    .eq("status", "delivered")
    .eq("cancelled", false)
    .eq("delivery_date", date);
  if (deliveredErr) loadErrors.push(`delivered: ${deliveredErr.message}`);
  // Failed attempts earn their points too.
  const failed = await failedAttempts(supabase, [user.id], date, date, { throwOnError: true }).catch((e: Error) => {
    loadErrors.push(e.message);
    return [];
  });
  const day = dayTotals(withTripPoints([...(deliveredRows ?? []), ...failed])).get(date) ?? { delivered: 0, points: 0, missingPoints: 0 };

  const { data, error: jobsErr } = await supabase
    .from("delivery_orders")
    .select("*, do_items(id, item_code, description, uom, qty)")
    .eq("driver_id", user.id)
    .eq("delivery_date", date)
    .eq("cancelled", false)
    .order("trip_no")
    .order("trip_seq")
    .order("created_at");
  if (jobsErr) loadErrors.push(`jobs: ${jobsErr.message}`);
  // DOs this driver failed on this day that the office has since sent out again (another trip, day or
  // driver): they stay in the trip they failed in, so the driver still sees them (and their points).
  const { data: attemptRows, error: attemptsErr } = await supabase
    .from("delivery_attempts")
    .select("id, do_id, driver_id, delivery_date, trip_no, failed_at, failed_reason, points, lost_on_cancel, do:delivery_orders!inner(do_no, customer_name, address, map_address, points, points_manual, status, driver_id, delivery_date, trip_no, cancelled)")
    .eq("driver_id", user.id)
    .eq("delivery_date", date)
    .order("failed_at");
  if (attemptsErr) loadErrors.push(`attempts: ${attemptsErr.message}`);
  if (loadErrors.length) {
    console.error(`driver page ${user.id} ${date}: ${loadErrors.join("; ")}`);
    return (
      <div className="mx-auto min-h-dvh max-w-lg bg-white">
        {/* Tries again by itself every 30 s, so the driver doesn't have to. */}
        <RealtimeRefresh table="delivery_orders" filter={`driver_id=eq.${user.id}`} everyMs={30_000} instant />
        <header className="flex h-[148px] items-center bg-black px-4">
          <img src="/kowhock-logo.png" alt="Kow Hock" width={400} height={278} className="h-12 w-auto" />
        </header>
        <div className="px-4 pt-4">
          <div className="card space-y-4 p-8 text-center text-slate-600">
            <p>{t.loadFailed}</p>
            <Link href={isToday ? "/driver" : `/driver?date=${date}`} className="inline-block rounded-lg bg-kh-yellow px-4 py-2 font-medium text-black">
              {t.tryAgain}
            </Link>
          </div>
        </div>
      </div>
    );
  }
  type FailedTry = { id: string; driver_id: string; delivery_date: string; trip_no: number; failed_at: string; failed_reason: string | null; do_no: string; customer_name: string; address: string | null; map_address: string | null; points: number | null; points_manual: boolean; failedTry: true };
  const failedTries: FailedTry[] = [];
  const keyedCards = new Map<string, number>(); // still-Failed DOs whose attempt has points keyed in by the office
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const { do: d, points, lost_on_cancel, ...a } of (attemptRows ?? []) as any[]) {
    // DO cancelled since (CN): the failed trip still shows and earns, unless its points were taken away on cancel.
    if (!attemptEarns(d.cancelled, lost_on_cancel)) continue;
    // Still Failed in this same trip: its own card already shows it (with the keyed-in points, if any).
    // A cancelled DO has no card of its own any more, so it shows as a failed try instead.
    if (!d.cancelled && d.status === "failed" && d.driver_id === a.driver_id && d.delivery_date === a.delivery_date && d.trip_no === a.trip_no) {
      if (points != null) keyedCards.set(a.do_id, points);
      continue;
    }
    // Failed more than once in one trip: one card.
    if (failedTries.some((f) => f.do_no === d.do_no && f.trip_no === a.trip_no)) continue;
    failedTries.push({ ...a, do_no: d.do_no, customer_name: d.customer_name, address: d.address, map_address: d.map_address, ...attemptPoints(points ?? null, d.points, d.points_manual), failedTry: true });
  }

  // In the order the office planned on the Driver status page: trip by trip, stop by stop, with any
  // failed tries at the end of their trip. Points shown per DO follow the trip rule (one full-points
  // DO per trip, the rest 1) — failed tries count in it like they do for commission.
  const ownJobs = ((data ?? []) as DeliveryOrder[]).map((j) => (keyedCards.has(j.id) ? { ...j, ...attemptPoints(keyedCards.get(j.id)!, j.points, j.points_manual) } : j));
  const withPoints = withTripPoints<DeliveryOrder | FailedTry>([...ownJobs, ...failedTries]);
  // A DO's points are only revealed to the driver once they've finished it (delivered, or failed —
  // which earns too). Stripped here on the server so they never reach the browser before that.
  const jobs = withPoints
    .filter((j): j is DeliveryOrder & { extraStop: boolean } => !("failedTry" in j))
    .map((j) => (pointsVisible(j.status) ? j : { ...j, points: null }));
  const done = jobs.filter((j) => j.status === "delivered").length;
  const trips: { no: number; jobs: typeof jobs; failed: (FailedTry & { extraStop: boolean })[] }[] = [];
  for (const j of jobs) {
    if (trips.at(-1)?.no === j.trip_no) trips.at(-1)!.jobs.push(j);
    else trips.push({ no: j.trip_no, jobs: [j], failed: [] });
  }
  for (const f of withPoints.filter((j): j is FailedTry & { extraStop: boolean } => "failedTry" in j)) {
    const trip = trips.find((x) => x.no === f.trip_no);
    if (trip) trip.failed.push(f);
    else trips.push({ no: f.trip_no, jobs: [], failed: [f] });
  }
  trips.sort((a, b) => a.no - b.no);

  // Pengerang times whole trips: OUT / BACK / KM per trip (lib/pengerang-trip.ts), not Start per DO.
  const pengerang = isPengerang(profile.branch);
  const runs = new Map<number, TripRun>();
  if (pengerang) {
    const { data: runRows, error: runsErr } = await supabase.from("trip_runs").select("trip_no, out_at, back_at, km").eq("driver_id", user.id).eq("date", date);
    // Without its OUT / BACK times the trip would look not started and could be keyed in again.
    if (runsErr) throw new Error(`driver page trip_runs: ${runsErr.message}`);
    for (const r of (runRows ?? []) as TripRun[]) runs.set(r.trip_no, r);
  }

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-white pb-10">
      {/* The office may add, move or re-order this driver's DOs at any time. */}
      <RealtimeRefresh table="delivery_orders" filter={`driver_id=eq.${user.id}`} everyMs={60_000} instant />
      <header className="sticky top-0 z-10 bg-black px-4 pb-5 pt-4 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/kowhock-logo.png" alt="Kow Hock" width={400} height={278} className="h-12 w-auto shrink-0" />
            <div className="min-w-0">
              <p className="text-sm text-white/70">{t.hi(profile.full_name)}</p>
              <h1 className="truncate text-lg font-semibold">{isToday ? `${t.today} · ${dayMonth(date)}` : dayMonth(date)}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-sm">
            <LangToggle lang={lang} />
            {profile.role !== "driver" && <Link href="/deliveries" className="text-white/80">{t.back}</Link>}
            <form action={signOut}><button className="text-white/80">{t.signOut}</button></form>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 text-sm">
          <Link href={`/driver?date=${shiftDate(date, -1)}`} className="rounded-lg bg-white/15 px-3 py-1.5" aria-label={t.prevDay}>‹</Link>
          <form className="flex flex-1 items-center gap-2">
            <input
              type="date"
              name="date"
              defaultValue={date}
              className="min-w-0 flex-1 rounded-lg bg-white/15 px-2 py-1.5 text-white [color-scheme:dark]"
            />
            <button className="rounded-lg bg-white/15 px-3 py-1.5">{t.go}</button>
          </form>
          <Link href={`/driver?date=${shiftDate(date, 1)}`} className="rounded-lg bg-white/15 px-3 py-1.5" aria-label={t.nextDay}>›</Link>
          {!isToday && <Link href="/driver" className="rounded-lg bg-kh-yellow px-3 py-1.5 font-medium text-black">{t.today}</Link>}
        </div>
        <div className="mt-4">
          <div className="flex justify-between text-sm">
            <span>{t.doneOf(done, jobs.length)}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-kh-yellow transition-all" style={{ width: `${jobs.length ? (done / jobs.length) * 100 : 0}%` }} />
          </div>
        </div>
      </header>

      <div className="space-y-3 px-4 pt-4">
        {showPoints && <CommissionBar lang={lang} date={date} isToday={isToday} delivered={day.delivered} points={day.points} missingPoints={day.missingPoints} />}
        {jobs.length === 0 && failedTries.length === 0 && (
          <div className="card p-10 text-center text-slate-500">{isToday ? t.noJobsToday : t.noJobsOn(day_(date))}</div>
        )}
        {trips.map(({ no, jobs: trip, failed: tripFailed }, i) => {
          // Folded while an earlier trip still has DOs to deliver, and once finished (components/TripFold.tsx). The driver taps to open.
          const finishedDos = (x: (typeof trips)[number]) => x.jobs.every((j) => j.status === "delivered" || j.status === "failed");
          const waitingOn = trips.slice(0, i).findIndex((x) => !finishedDos(x));
          // Pengerang: finished only once the back time is in (TripClock below needs it keyed in first).
          const finished = finishedDos(trips[i]) && (!pengerang || !trip.length || !!runs.get(no)?.back_at);
          const state: TripState = waitingOn >= 0 ? "waiting" : finished ? "finished" : "active";
          const doneNote = t.tripDone(trip.filter((x) => x.status === "delivered").length, trip.length);
          return (
            // Numbered 1, 2, 3… over the trips that have DOs, like Driver status (the saved trip_no can skip).
            <TripFold
              key={no}
              state={state}
              title={t.trip(i + 1)}
              openNote={doneNote}
              foldedNote={state === "waiting" ? t.tripLater(waitingOn + 1) : state === "finished" ? t.tripFinished(trip.filter((x) => x.status === "delivered").length, trip.length) : doneNote}
            >
              {trip.map((j) => (
                <JobCard key={j.id} job={j} driverName={profile.full_name} lang={lang} locked={date < today} showPoints={showPoints} tripStart={pengerang} />
              ))}
              {/* Pengerang: once the trip started, KM + Time back to branch for the whole trip. */}
              {pengerang && (runs.get(no)?.out_at || (isToday && trip.some((x) => x.status !== "assigned"))) && (
                <TripClock
                  date={date}
                  tripNo={no}
                  out={fmtTime(runs.get(no)?.out_at)}
                  back={fmtTime(runs.get(no)?.back_at)}
                  km={runs.get(no)?.km ?? null}
                  allFinished={trip.every((x) => x.status === "delivered" || x.status === "failed")}
                  lang={lang}
                />
              )}
              {/* Failed here and since sent out again: read-only, so the driver still sees it and its points. */}
              {tripFailed.map((f) => (
                <article key={f.id} className="card space-y-2 border-rose-200 bg-rose-50/40 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500">
                        {f.do_no}
                        {showPoints && (
                          <span className="ml-1.5 rounded bg-kh-yellow/25 px-1.5 font-medium text-slate-900">
                            ⭐ {f.points == null ? t.ptsPending : t.pts(f.points)}
                          </span>
                        )}
                      </p>
                      <h2 className="text-lg font-semibold leading-tight text-slate-900">{f.customer_name}</h2>
                    </div>
                    <DoBadge status="failed" label={t.status.failed} at={f.failed_at} />
                  </div>
                  {mapAddress(f) && <p className="text-sm text-slate-700">{mapAddress(f)}</p>}
                  {f.failed_reason && <p className="text-sm text-rose-600">{t.failed(t.failReasons[f.failed_reason] ?? f.failed_reason)}</p>}
                  <p className="text-xs text-slate-500">↻ {t.givenOutAgain}</p>
                </article>
              ))}
            </TripFold>
          );
        })}
      </div>
    </div>
  );
}
