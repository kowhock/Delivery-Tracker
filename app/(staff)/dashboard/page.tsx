import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { BRANCHES, RETIRED_DO_PREFIXES, deliveredOrSoldBy, lockedBranches, pageBranch, userBranches } from "@/lib/branches";
import { RANGES, countByDay, monthGrid, partOfDay, pickDay, pickMonth, pickRange, shiftMonth, sumCounts } from "@/lib/calendar";
import { dayLabel, driverLabel, fmtQty, mapAddress, todayMY } from "@/lib/format";
import { getStaffT } from "@/lib/staff-lang";
import { TIME_SLOTS, type DoStatus, type TimeSlot } from "@/lib/types";
import { DoBadge } from "@/components/StatusBadge";
import { LiveClock } from "@/components/LiveClock";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { WorkHistory } from "@/components/WorkHistory";
import { NavLink, NavSelect, PendingNav, PendingSpinner } from "@/components/PendingNav";
import { CalendarIcon, CheckCircleIcon, ClipboardIcon, InboxIcon, TruckIcon, UserCheckIcon, XCircleIcon } from "@/components/Icons";

/**
 * Staff home: counts for today / this week / this month (`range`), and a month calendar of DOs by delivery date. Tapping a day (not before) lists its DOs
 * (customer, driver, items) grouped by status. Read only.
 *
 * Shows the same DOs as the Deliveries page's default view: not cancelled, not O/C or supplier delivery
 * (our drivers don't take those), no retired branch prefixes, kept to the user's branches (lockedBranches).
 */

const DOT: Record<DoStatus, string> = {
  pending: "bg-slate-400",
  assigned: "bg-sky-500",
  out_for_delivery: "bg-amber-500",
  delivered: "bg-emerald-500",
  failed: "bg-rose-500",
};

// Calendar labels ("Delivered 12"): solid colours, same family as DOT, dark enough for white text.
const PILL: Record<DoStatus, string> = {
  pending: "bg-slate-500 text-white",
  assigned: "bg-sky-600 text-white",
  out_for_delivery: "bg-amber-500 text-amber-950",
  delivered: "bg-emerald-600 text-white",
  failed: "bg-rose-600 text-white",
};

// The order the day panel lists them in: what's planned / on the road first.
const DAY_ORDER: DoStatus[] = ["assigned", "out_for_delivery", "delivered", "pending", "failed"];

// Top cards: a tinted round badge with an icon, in the status colour.
const TILE = {
  pending: { badge: "bg-slate-100 text-slate-600", Icon: InboxIcon },
  assigned: { badge: "bg-sky-100 text-sky-700", Icon: UserCheckIcon },
  out_for_delivery: { badge: "bg-amber-100 text-amber-700", Icon: TruckIcon },
  delivered: { badge: "bg-emerald-100 text-emerald-700", Icon: CheckCircleIcon },
  failed: { badge: "bg-rose-100 text-rose-700", Icon: XCircleIcon },
  outstanding: { badge: "bg-violet-100 text-violet-700", Icon: ClipboardIcon },
} as const;

// The period switch: same look as the Deliveries page's date tabs.
const TAB = "rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap";
const TAB_ON = "bg-white text-slate-900 shadow-sm";
const TAB_OFF = "text-slate-500 hover:text-slate-900";

const ROWS = 1000; // PostgREST hands back at most this many rows per request

type DayDo = {
  id: string;
  do_no: string;
  customer_name: string;
  address: string | null;
  map_address: string | null;
  status: DoStatus;
  time_slot: TimeSlot | null;
  trip_no: number;
  trip_seq: number;
  delivered_at: string | null;
  driver: { full_name: string; lorry_no: string | null } | null;
  do_items: { id: string; item_code: string; description: string | null; uom: string | null; qty: number }[];
};

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ month?: string; day?: string; branch?: string; range?: string; who?: string }> }) {
  const sp = await searchParams;
  const today = todayMY();
  const month = pickMonth(sp.month, today);
  // Only a tapped day loads its DOs (with items): opening the dashboard doesn't, to keep it quick.
  const day = pickDay(sp.day, month);
  // The first four tiles count DOs delivered (by delivery date) in this period.
  const { range, from: rangeFrom, to: rangeTo } = pickRange(sp.range, today);

  const { supabase, profile } = await requireStaff();
  const { t } = await getStaffT();
  const T = t.dashboard;
  const locked = lockedBranches(profile);
  const pickedBranch = pageBranch(sp.branch, profile);
  const branch = BRANCHES.some((b) => b.code === pickedBranch) ? pickedBranch : "";

  // The Deliveries page's default filters (see its `filtered`), without the date / search / tab parts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scope = <Q extends Record<"eq" | "or" | "not", any>>(query: Q): Q => {
    for (const p of RETIRED_DO_PREFIXES) query = query.not("do_no", "ilike", `${p}-%`);
    query = query.eq("cancelled", false).eq("is_oc", false).eq("supplier_delivery", false);
    if (locked) query = query.or(deliveredOrSoldBy(locked));
    if (branch) query = query.or(`branch.eq.${branch},helper_branch.eq.${branch}`);
    return query;
  };

  // Every DO's date and status from `from` to `to`, a page of ROWS at a time.
  const datesAndStatuses = async (from: string, to: string) => {
    const rows: { delivery_date: string; status: DoStatus }[] = [];
    for (let at = 0; ; at += ROWS) {
      const { data, error } = await scope(supabase.from("delivery_orders").select("delivery_date, status"))
        .gte("delivery_date", from)
        .lte("delivery_date", to)
        .order("id")
        .range(at, at + ROWS - 1);
      if (error) throw new Error(`Loading the calendar failed: ${error.message}`);
      rows.push(...((data ?? []) as typeof rows));
      if (!data || data.length < ROWS) return rows;
    }
  };

  const weeks = monthGrid(month);
  const gridFrom = weeks[0][0];
  const gridTo = weeks.at(-1)!.at(-1)!;

  let outstandingQ = supabase
    .from("do_outstanding")
    .select("id, delivery:delivery_orders!inner(id)", { count: "exact", head: true })
    .is("cleared_at", null);
  if (locked) outstandingQ = outstandingQ.or(deliveredOrSoldBy(locked), { referencedTable: "delivery" });
  if (branch) outstandingQ = outstandingQ.or(`branch.eq.${branch},helper_branch.eq.${branch}`, { referencedTable: "delivery" });

  const [gridRows, { count: failedCount }, { count: outstanding }, dayRes] = await Promise.all([
    // The grid, stretched to take in the tiles' period when another month is on screen.
    datesAndStatuses(gridFrom < rangeFrom ? gridFrom : rangeFrom, gridTo > rangeTo ? gridTo : rangeTo),
    scope(supabase.from("delivery_orders").select("id", { count: "exact", head: true })).eq("status", "failed"),
    outstandingQ,
    day
      ? scope(
          supabase
            .from("delivery_orders")
            .select(
              "id, do_no, customer_name, address, map_address, status, time_slot, trip_no, trip_seq, delivered_at, driver:profiles!delivery_orders_driver_id_fkey(full_name, lorry_no), do_items(id, item_code, description, uom, qty)"
            )
        )
          .eq("delivery_date", day)
          .order("do_no")
          .limit(ROWS)
      : Promise.resolve({ data: [] as DayDo[], error: null }),
  ]);
  if (dayRes.error) throw new Error(`Loading the day's DOs failed: ${dayRes.error.message}`);

  const counts = countByDay(gridRows);
  const rangeCounts = sumCounts(counts, rangeFrom, rangeTo);
  const monthRows = gridRows.filter((r) => r.delivery_date.startsWith(month + "-"));
  const monthDelivered = monthRows.filter((r) => r.status === "delivered").length;

  const dayDos = (dayRes.data ?? []) as unknown as DayDo[];
  const groups = DAY_ORDER.map((s) => ({
    status: s,
    dos: dayDos
      .filter((d) => d.status === s)
      .sort((a, b) =>
        (a.driver?.full_name ?? "￿").localeCompare(b.driver?.full_name ?? "￿") || a.trip_no - b.trip_no || a.trip_seq - b.trip_seq
      ),
  })).filter((g) => g.dos.length);

  // Links keep the picked branch (when it isn't the user's default), and on this page the tiles' period.
  const keepBranch: Record<string, string> = sp.branch ? { branch: sp.branch } : {};
  // `who`: the Activity section's person, kept while admins tap through days.
  const keep: Record<string, string> = { ...keepBranch, ...(range !== "today" && { range }), ...(sp.who && { who: sp.who }) };
  const href = (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams(Object.entries({ ...keep, ...params }).filter((e): e is [string, string] => !!e[1]));
    return `/dashboard${qs.size ? `?${qs}` : ""}`;
  };
  const deliveriesHref = (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams({ ...keepBranch, ...params });
    return `/deliveries${qs.size ? `?${qs}` : ""}`;
  };

  const hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kuala_Lumpur" }));
  const name = (profile.full_name || "").split(" ")[0] || profile.full_name;

  const fmt = (d: string, year: boolean) =>
    new Date(d + "T00:00:00Z").toLocaleDateString(t.locale, { day: "2-digit", month: "short", ...(year && { year: "numeric" }), timeZone: "UTC" });
  const period = T.asOf(T.ranges[range], range === "today" ? fmt(today, true) : `${fmt(rangeFrom, false)} – ${fmt(rangeTo, true)}`);
  // The Deliveries page opens on today by itself; other periods go as from / to.
  const rangeParams: Record<string, string> = range === "today" ? {} : { from: rangeFrom, to: rangeTo };
  const tiles: { key: keyof typeof TILE; count: number; href: string; hint: string; foot: string }[] = [
    { key: "pending", count: rangeCounts.pending ?? 0, href: deliveriesHref(rangeParams), hint: T.hints.pending, foot: period },
    { key: "assigned", count: rangeCounts.assigned ?? 0, href: deliveriesHref(rangeParams), hint: T.hints.assigned, foot: period },
    { key: "out_for_delivery", count: rangeCounts.out_for_delivery ?? 0, href: deliveriesHref(rangeParams), hint: T.hints.out_for_delivery, foot: period },
    { key: "delivered", count: rangeCounts.delivered ?? 0, href: deliveriesHref({ show: "delivered", ...rangeParams }), hint: T.hints.delivered(rangeCounts.total, range), foot: period },
    { key: "failed", count: failedCount ?? 0, href: deliveriesHref({ show: "failed" }), hint: T.hints.failed, foot: T.allDates },
    { key: "outstanding", count: outstanding ?? 0, href: "/outstanding", hint: T.hints.outstanding, foot: T.allDates },
  ];

  const monthName = new Date(month + "-01T00:00:00Z").toLocaleDateString(t.locale, { month: "long", year: "numeric", timeZone: "UTC" });
  // Mon … Sun, from a week known to start on a Monday.
  const weekdays = monthGrid("2027-02")[0].map((d) => new Date(d + "T00:00:00Z").toLocaleDateString(t.locale, { weekday: "short", timeZone: "UTC" }));

  return (
    <PendingNav>
      <div className="space-y-6">
        <RealtimeRefresh table="delivery_orders" filter={branch ? `branch=eq.${branch}` : undefined} />
        {/* …and DOs handed over to it, which its counts include too (live updates take one filter each). */}
        {branch && <RealtimeRefresh table="delivery_orders" filter={`helper_branch=eq.${branch}`} />}

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3 sm:gap-4">
            {/* The KH lorry mascot, beside the greeting (240px wide file, shown at 64–80px). */}
            <img src="/kh-mascot.png" alt="" width={240} height={219} className="h-14 w-auto shrink-0 sm:h-[4.5rem]" />
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{T.hello[partOfDay(hour)](name)}</h1>
              <p className="mt-1 text-slate-500">{T.subtitle}</p>
            </div>
          </div>
          <LiveClock initial={new Date().toISOString()} locale={t.locale} />
        </div>

        <section className="card p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-brand-700">{T.priorities[range]}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <nav aria-label={T.priorities[range]} className="flex rounded-lg bg-slate-100 p-0.5">
                {RANGES.map((r) => (
                  <NavLink
                    key={r}
                    href={href({ month: sp.month, day: sp.day, range: r === "today" ? undefined : r })}
                    scroll={false}
                    aria-current={r === range ? "page" : undefined}
                    className={`${TAB} ${r === range ? TAB_ON : TAB_OFF}`}
                  >
                    {T.ranges[r]}
                  </NavLink>
                ))}
              </nav>
              {(!locked || locked.length > 1) && (
                <NavSelect
                  aria-label={t.deliveries.branch}
                  value={branch || "all"}
                  options={[
                    { value: "all", label: t.deliveries.allShort, href: href({ month: sp.month, day: sp.day, branch: "all" }) },
                    ...BRANCHES.filter((b) => !locked || locked.includes(b.code)).map((b) => ({
                      value: b.code,
                      label: `${"short" in b ? b.short : b.name}${!locked && userBranches(profile.branch).includes(b.code) ? " ★" : ""}`,
                      href: href({ month: sp.month, day: sp.day, branch: b.code }),
                    })),
                  ]}
                  className="input w-auto px-2 py-1 text-xs"
                />
              )}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tiles.map((tile) => {
              const { badge, Icon } = TILE[tile.key];
              return (
                <Link
                  key={tile.key}
                  href={tile.href}
                  title={T.view}
                  className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:shadow-md sm:p-5"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-sm text-slate-600">{T.tiles[tile.key]}</span>
                    <span className={`grid size-10 shrink-0 place-items-center rounded-full ${badge}`}>
                      <Icon className="size-5" />
                    </span>
                  </span>
                  <span className="-mt-1 text-3xl font-bold tabular-nums tracking-tight text-slate-900">{tile.count}</span>
                  <span className="mt-1 text-sm text-slate-500">{tile.hint}</span>
                  <span className="mt-3 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
                    {tile.foot}
                    <span className="text-brand-700 opacity-0 transition group-hover:opacity-100">→</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="card p-4 sm:p-5 lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-brand-700">
                  <CalendarIcon className="size-4" />
                  {T.calendar}
                </h2>
                <p className="text-xs text-slate-500">{T.monthSummary(monthRows.length, monthDelivered)}</p>
              </div>
              <div className="flex items-center gap-1">
                <PendingSpinner />
                <NavLink href={href({ month: shiftMonth(month, -1) })} scroll={false} aria-label={T.prevMonth} className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                  ‹
                </NavLink>
                <span className="min-w-36 text-center font-medium">{monthName}</span>
                <NavLink href={href({ month: shiftMonth(month, 1) })} scroll={false} aria-label={T.nextMonth} className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                  ›
                </NavLink>
                {month !== today.slice(0, 7) && (
                  <NavLink href={href({})} scroll={false} className="ml-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900">
                    {T.thisMonth}
                  </NavLink>
                )}
              </div>
            </div>

            {/* What each colour means: the same labels as in the day boxes. */}
            <div className="mb-3 flex flex-wrap gap-1.5">
              {DAY_ORDER.map((s) => (
                <span key={s} title={t.status[s]} className={`rounded-md px-2 py-1 text-xs font-medium ${PILL[s]}`}>
                  {T.short[s]}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-400">
              {weekdays.map((w) => (
                <div key={w} className="py-1">{w}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {weeks.flat().map((d) => {
                const c = counts[d];
                const inMonth = d.startsWith(month + "-");
                const selected = d === day;
                return (
                  <NavLink
                    key={d}
                    href={href({ month: d.slice(0, 7), day: d })}
                    scroll={false}
                    aria-current={selected ? "date" : undefined}
                    className={`flex min-h-16 min-w-0 flex-col rounded-lg border p-1 text-left transition sm:min-h-24 sm:p-1.5 ${
                      selected ? "border-brand-600 bg-brand-50 ring-2 ring-brand-100" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                    } ${inMonth ? "" : "opacity-40"}`}
                  >
                    <span className="flex items-center justify-between">
                      <span
                        className={`grid size-6 place-items-center rounded-full text-xs font-medium tabular-nums ${
                          d === today ? "bg-brand-700 text-white" : "text-slate-700"
                        }`}
                      >
                        {Number(d.slice(8))}
                      </span>
                      {c && <span className="hidden text-[10px] font-semibold text-slate-500 sm:inline">{c.total}</span>}
                    </span>
                    {/* One coloured label per status: "Delivered 12" (phones: just the number, the box is too narrow). */}
                    {c && (
                      <span className="mt-1 flex flex-col gap-0.5">
                        {DAY_ORDER.filter((s) => c[s]).map((s) => (
                          <span
                            key={s}
                            title={`${t.status[s]}: ${c[s]}`}
                            className={`flex items-center justify-between gap-1 rounded px-1 py-0.5 text-[10px] font-medium leading-tight tabular-nums sm:text-[11px] ${PILL[s]}`}
                          >
                            <span className="hidden truncate sm:inline">{T.short[s]}</span>
                            <span className="shrink-0">{c[s]}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </section>

          <section className="card p-4 sm:p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
            {!day ? (
              <p className="py-10 text-center text-sm text-slate-500">{T.pickDay}</p>
            ) : (
              <>
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <h2 className="font-semibold">{dayLabel(day, today, { today: t.today, tomorrow: t.day.tomorrow }, t.locale)}</h2>
                  <span className="text-sm text-slate-500">{T.dosOn(dayDos.length)}</span>
                </div>
                {!dayDos.length && <p className="py-8 text-center text-sm text-slate-500">{T.noDos}</p>}
                <div className="space-y-5">
                  {groups.map((g) => (
                    <div key={g.status}>
                      <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <span className={`size-2 rounded-full ${DOT[g.status]}`} />
                        {t.status[g.status]} · {g.dos.length}
                      </h3>
                      <ul className="space-y-2">
                        {g.dos.map((d) => (
                          <li key={d.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-900">{d.customer_name}</p>
                                <p className="text-xs text-slate-500">
                                  <Link href={deliveriesHref({ q: d.do_no })} className="font-medium text-brand-700 hover:underline">{d.do_no}</Link>
                                  {d.time_slot && <> · {TIME_SLOTS[d.time_slot]}</>}
                                </p>
                              </div>
                              <DoBadge status={d.status} label={t.status[d.status]} at={d.status === "delivered" ? d.delivered_at : null} />
                            </div>
                            <p className="mt-1 text-xs text-slate-600">
                              {d.driver ? (
                                <>
                                  {driverLabel(d.driver)} · {T.trip(d.trip_no)}
                                </>
                              ) : (
                                <span className="text-slate-400">{T.noDriver}</span>
                              )}
                            </p>
                            {mapAddress(d) && <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{mapAddress(d)}</p>}
                            {d.do_items.length ? (
                              <ul className="mt-2 space-y-0.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                                {d.do_items.map((i) => (
                                  <li key={i.id} className="flex justify-between gap-3">
                                    <span className="min-w-0">{i.description || i.item_code}</span>
                                    <span className="shrink-0 tabular-nums text-slate-500">
                                      {fmtQty(i.qty)} {i.uom ?? ""}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="mt-2 text-xs text-slate-400">{T.noItems}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>

        {/* Admins: who did what on the calendar's day (today until one is tapped). Streams in after the rest. */}
        {profile.role === "admin" && (
          <section id="activity" className="card p-4 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-brand-700">
              <ClipboardIcon className="size-4" />
              {t.history.title}
              <span className="font-normal normal-case tracking-normal text-slate-500">
                · {dayLabel(day ?? today, today, { today: t.today, tomorrow: t.day.tomorrow }, t.locale)}
              </span>
            </h2>
            <Suspense fallback={<p className="py-6 text-center text-sm text-slate-400">…</p>}>
              <WorkHistory
                day={day ?? today}
                who={sp.who ?? ""}
                query={Object.fromEntries(Object.entries({ ...keep, month: sp.month, day: sp.day }).filter((e): e is [string, string] => !!e[1]))}
              />
            </Suspense>
          </section>
        )}
      </div>
    </PendingNav>
  );
}
