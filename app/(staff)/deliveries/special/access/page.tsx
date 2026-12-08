import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { StaffAccessToggle } from "@/components/StaffAccessToggle";
import { BranchPointsToggle } from "@/components/BranchPointsToggle";
import { LORRY_BRANCHES, lockedBranches, userBranches } from "@/lib/branches";
import { AccountsAdmin, type AccountRow } from "@/components/AccountsAdmin";
import { canManageAccounts, usernameOf } from "@/lib/accounts";
import { createAdminClient, NO_SERVICE_KEY } from "@/lib/supabase/admin";

/**
 * Admin: what each dispatcher may do beyond the usual (lib/access.ts). Admins always can.
 * An admin with a branch (e.g. a franchise's) sees only their branch's dispatchers and points switch.
 * Accounts (make a login, reset a password) only shows for admins with every branch.
 */
export default async function AdminAccessPage() {
  const { supabase, profile } = await requireAdmin();
  const locked = lockedBranches(profile);
  const { data } = await supabase.from("profiles").select("id, full_name, branch, sdo_goods, points_edit").eq("role", "dispatcher").order("full_name");
  const { data: settings } = await supabase.from("branch_settings").select("branch").eq("points_off", true);
  const pointsOff = new Set((settings ?? []).map((r) => r.branch as string));
  const dispatchers = ((data ?? []) as { id: string; full_name: string; branch: string | null; sdo_goods: boolean | null; points_edit: boolean | null }[])
    .filter((d) => !locked || (userBranches(d.branch).length > 0 && userBranches(d.branch).every((b) => locked.includes(b))));
  const branches = LORRY_BRANCHES.filter((b) => !locked || locked.includes(b.code));
  const accounts = canManageAccounts(profile) ? await loadAccounts(supabase) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href="/deliveries" className="text-sm text-slate-500 hover:text-slate-900">← Deliveries</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin access</h1>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-500">
          <li>
            <b>Special order</b>: create, edit and print Kurang Hantar special orders (every branch),
            and edit special orders once printed. Every other special order is open to all staff until printed.
          </li>
          <li>
            <b>Edit points</b>: change a DO&apos;s points on Driver status and the trip form. Anyone can set points on the special DO form.
            Anyone can still run &quot;Calculate missing points&quot;.
          </li>
          <li>Admins can always do both. Only admins can void.</li>
        </ul>
      </div>
      <div className="card divide-y divide-slate-100">
        {dispatchers.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
            <span className="flex-1 text-sm font-medium">
              {d.full_name}
              {d.branch && <span className="ml-2 text-xs font-normal text-slate-500">{d.branch}</span>}
            </span>
            <StaffAccessToggle profileId={d.id} access="sdo_goods" allowed={!!d.sdo_goods} />
            <StaffAccessToggle profileId={d.id} access="points_edit" allowed={!!d.points_edit} />
          </div>
        ))}
        {dispatchers.length === 0 && <p className="p-5 text-sm text-slate-500">No dispatchers yet.</p>}
      </div>

      <div>
        <h2 className="text-lg font-semibold tracking-tight">Points per branch</h2>
        <p className="mt-1 text-sm text-slate-500">
          Off: the branch&apos;s DOs earn 0 points, so its trips add nothing to drivers&apos; points or commission.
          Switching changes the branch&apos;s DOs not delivered yet; delivered and failed DOs keep their points.
          Points keyed in by hand always stay as keyed.
        </p>
      </div>
      <div className="card divide-y divide-slate-100">
        {branches.map((b) => (
          <BranchPointsToggle key={b.code} branch={b.code} name={b.name} on={!pointsOff.has(b.code)} />
        ))}
      </div>

      {accounts && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Accounts</h2>
            <p className="mt-1 text-sm text-slate-500">
              Make a login (it works at once, nothing is emailed) and reset a forgotten password. Only admins with every branch see this.
            </p>
          </div>
          <AccountsAdmin accounts={accounts.rows} keyMissing={accounts.keyMissing} />
        </section>
      )}
    </div>
  );
}

/** Everyone's profile with their username (the login email lives in Supabase Auth, read with the service key). */
async function loadAccounts(supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"]): Promise<{ rows: AccountRow[]; keyMissing: string | null }> {
  const admin = createAdminClient();
  if (!admin) return { rows: [], keyMissing: NO_SERVICE_KEY };
  const emails = new Map<string, string>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { rows: [], keyMissing: `Could not read the logins: ${error.message}` };
    for (const u of data.users) emails.set(u.id, u.email ?? "");
    if (data.users.length < 1000) break;
  }
  const { data } = await supabase.from("profiles").select("id, full_name, role, branch").order("full_name");
  const rows = ((data ?? []) as Omit<AccountRow, "username">[])
    .filter((p) => emails.has(p.id) && emails.get(p.id) !== process.env.SUPABASE_SYNC_EMAIL) // not the AutoCount sync's login
    .map((p) => ({ ...p, username: usernameOf(emails.get(p.id)) }));
  return { rows, keyMissing: null };
}
