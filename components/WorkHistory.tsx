import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { deliveredOrSoldBy, lockedBranches, ownOrBorrowedBy } from "@/lib/branches";
import { addDays, fmtTime } from "@/lib/format";
import { getStaffT } from "@/lib/staff-lang";
import { EVENT_LABEL } from "@/lib/types";
import { NavLink } from "@/components/PendingNav";

/**
 * The dashboard's Activity section (admins): who did what on the calendar's day — every DO action
 * (status_events) and lorry action (lorry_events), newest first. Read only. Rendered inside <Suspense>,
 * so the rest of the dashboard doesn't wait for it.
 *
 * Kept small: the people who did something (tap to see only theirs) and the latest SHOWN actions; the rest
 * open in place. Events without a person came from the AutoCount sync. Not recorded yet: Outstanding notes,
 * account changes, points / commission.
 *
 * An admin with branches sees only theirs (lockedBranches): DOs they deliver, sold or help deliver, and lorries
 * they own or borrow. Filtered here because the tables' RLS only keeps franchise users to their branches.
 */

const CAP = 500; // newest rows per table loaded for one day; a normal day is a few hundred
const SHOWN = 8;
const SYSTEM = "system";

type DoEvent = {
  id: number;
  status: string;
  note: string | null;
  created_at: string;
  actor_id: string | null;
  actor: { full_name: string } | null;
  delivery: { do_no: string } | null;
};
type LorryEvent = {
  id: number;
  note: string;
  created_at: string;
  actor_id: string | null;
  actor: { full_name: string } | null;
  lorry: { lorry_no: string } | null;
};
type Row = { key: string; at: string; actorId: string | null; actor: string | null; what: string; doNo: string | null; note: string | null };

/** `day`: YYYY-MM-DD (Malaysia). `who`: a profile id or "system", to show one person's. `query`: the dashboard's other link params, kept. */
export async function WorkHistory({ day, who, query }: { day: string; who: string; query: Record<string, string> }) {
  const { supabase, profile } = await requireStaff();
  if (profile.role !== "admin") return null;
  const { t } = await getStaffT();
  const T = t.history;

  const from = `${day}T00:00:00+08:00`;
  const to = `${addDays(day, 1)}T00:00:00+08:00`;
  // !inner: an event whose DO / lorry isn't the admin's branches' is left out, not just shown without its number.
  const locked = lockedBranches(profile);
  const inner = locked ? "!inner" : "";
  let doQ = supabase
    .from("status_events")
    .select(`id, status, note, created_at, actor_id, actor:profiles!status_events_actor_id_fkey(full_name), delivery:delivery_orders${inner}(do_no)`)
    .gte("created_at", from)
    .lt("created_at", to);
  let lorryQ = supabase
    .from("lorry_events")
    .select(`id, note, created_at, actor_id, actor:profiles!lorry_events_actor_id_fkey(full_name), lorry:lorries${inner}(lorry_no)`)
    .gte("created_at", from)
    .lt("created_at", to);
  if (locked) {
    doQ = doQ.or(deliveredOrSoldBy(locked), { referencedTable: "delivery" });
    lorryQ = lorryQ.or(ownOrBorrowedBy(locked), { referencedTable: "lorry" });
  }
  const [doRes, lorryRes] = await Promise.all([
    doQ
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(CAP)
      .overrideTypes<DoEvent[], { merge: false }>(),
    lorryQ
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(CAP)
      .overrideTypes<LorryEvent[], { merge: false }>(),
  ]);
  if (doRes.error || lorryRes.error) return <p className="text-sm text-rose-600">{(doRes.error ?? lorryRes.error)!.message}</p>;
  const doEvents = doRes.data ?? [];
  const lorryEvents = lorryRes.data ?? [];
  const capped = doEvents.length >= CAP || lorryEvents.length >= CAP;

  const all: Row[] = [
    ...doEvents.map((e) => ({
      key: `d${e.id}`,
      at: e.created_at,
      actorId: e.actor_id,
      actor: e.actor?.full_name ?? null,
      // Remarks saved before 2026-12-09 were filed under the DO's status ("… remarks typed", no text).
      what: EVENT_LABEL[/ remarks (typed|cleared)$/.test(e.note ?? "") ? "remarks" : e.status] ?? e.status,
      doNo: e.delivery?.do_no ?? null,
      note: e.note,
    })),
    ...lorryEvents.map((e) => ({
      key: `l${e.id}`,
      at: e.created_at,
      actorId: e.actor_id,
      actor: e.actor?.full_name ?? null,
      what: T.lorry(e.lorry?.lorry_no ?? "?"),
      doNo: null,
      note: e.note,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  // Who did something that day, busiest first; System last.
  const people = new Map<string, { name: string; count: number }>();
  for (const r of all) {
    const id = r.actorId ?? SYSTEM;
    const p = people.get(id) ?? { name: r.actorId ? (r.actor ?? "?") : T.system, count: 0 };
    p.count++;
    people.set(id, p);
  }
  const chips = [...people.entries()].sort(
    ([a, x], [b, y]) => Number(a === SYSTEM) - Number(b === SYSTEM) || y.count - x.count || x.name.localeCompare(y.name)
  );
  const picked = who && people.has(who) ? who : "";
  const rows = picked ? all.filter((r) => (r.actorId ?? SYSTEM) === picked) : all;

  const href = (id: string) => {
    const rest = Object.fromEntries(Object.entries(query).filter(([k]) => k !== "who")); // "Everyone" drops it
    const qs = new URLSearchParams({ ...rest, ...(id && { who: id }) });
    return `/dashboard${qs.size ? `?${qs}` : ""}`;
  };
  const CHIP = "rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap";
  const chipLook = (on: boolean) => (on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:text-slate-900");
  const line = (r: Row) => (
    <li key={r.key} className="flex gap-3 py-2 text-sm">
      <span className="w-14 shrink-0 pt-0.5 text-xs tabular-nums text-slate-400">{fmtTime(r.at)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate">
          <span className="font-medium text-slate-900">{r.actorId ? (r.actor ?? "?") : T.system}</span>
          <span className="text-slate-400"> · </span>
          <span className="text-slate-700">{r.what}</span>
          {r.doNo && (
            <>
              <span className="text-slate-400"> · </span>
              <Link href={`/deliveries?${new URLSearchParams({ q: r.doNo })}`} className="font-medium text-brand-700 hover:underline">
                {r.doNo}
              </Link>
            </>
          )}
        </p>
        {r.note && <p className="line-clamp-2 text-xs text-slate-500">{r.note}</p>}
      </div>
    </li>
  );

  if (!all.length) return <p className="py-6 text-center text-sm text-slate-500">{T.none}</p>;
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-1.5">
        <NavLink href={href("")} scroll={false} className={`${CHIP} ${chipLook(!picked)}`}>
          {T.everyone} · {all.length}
        </NavLink>
        {chips.map(([id, p]) => (
          <NavLink key={id} href={href(id)} scroll={false} className={`${CHIP} ${chipLook(picked === id)}`}>
            {p.name} · {p.count}
          </NavLink>
        ))}
      </div>
      <ul className="divide-y divide-slate-100">{rows.slice(0, SHOWN).map(line)}</ul>
      {rows.length > SHOWN && (
        // The rest open in place (no reload); the summary hides once open.
        <details className="group">
          <summary className="cursor-pointer list-none py-2 text-center text-xs font-medium text-brand-700 hover:underline group-open:hidden">
            {T.showAll(rows.length)}
          </summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">{rows.slice(SHOWN).map(line)}</ul>
        </details>
      )}
      <p className="mt-2 text-xs text-slate-400">
        {capped && <>{T.tooMany(CAP)} </>}
        {T.notCovered}
      </p>
    </>
  );
}
