"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { createAccount, resetPassword } from "@/app/actions";
import { MIN_PASSWORD, USERNAME_DOMAIN } from "@/lib/accounts";
import { BRANCHES } from "@/lib/branches";

export type AccountRow = { id: string; full_name: string; role: string; branch: string | null; username: string };

/** Admin access → Accounts: make a login and reset a forgotten password (admins with every branch only). */
export function AccountsAdmin({ accounts, keyMissing }: { accounts: AccountRow[]; keyMissing: string | null }) {
  const [state, action, pending] = useActionState(createAccount, undefined);
  const formRef = useRef<HTMLFormElement>(null);
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (state?.done) formRef.current?.reset();
  }, [state]);

  if (keyMissing) return <p className="card p-5 text-sm text-amber-700">{keyMissing}</p>;

  const q = search.trim().toLowerCase();
  const shown = accounts.filter((a) => !q || a.full_name.toLowerCase().includes(q) || a.username.includes(q) || (a.branch ?? "").toLowerCase().includes(q));

  return (
    <div className="space-y-4">
      <form ref={formRef} action={action} className="card space-y-4 p-5">
        <h3 className="font-semibold">New account</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Username</span>
            <input name="username" required autoComplete="off" autoCapitalize="none" placeholder="ali" className="input lowercase" />
            <span className="mt-1 block text-xs text-slate-500">Signs in as this (saved as name@{USERNAME_DOMAIN}).</span>
          </label>
          <label className="block">
            <span className="label">Password</span>
            {/* Shown as typed: the admin passes it on to the person. */}
            <input name="password" required minLength={MIN_PASSWORD} autoComplete="new-password" className="input" />
          </label>
          <label className="block">
            <span className="label">Display name</span>
            <input name="full_name" required placeholder="Ali" className="input" />
          </label>
          <label className="block">
            <span className="label">Role</span>
            <select name="role" defaultValue="driver" className="input">
              <option value="driver">Driver</option>
              <option value="dispatcher">Dispatcher (office staff)</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Real name (optional)</span>
            <input name="real_name" className="input" />
          </label>
          <label className="block">
            <span className="label">Phone (optional)</span>
            <input name="phone" inputMode="tel" className="input" />
          </label>
        </div>
        <fieldset>
          <legend className="label">Branch — leave all unticked for every branch</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
            {BRANCHES.map((b) => (
              <label key={b.code} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="branch" value={b.code} className="size-4" />
                {b.name}
              </label>
            ))}
          </div>
        </fieldset>
        {state?.error && <p className="text-sm text-rose-700">{state.error}</p>}
        {state?.done && <p className="text-sm text-emerald-700">{state.done}</p>}
        <div className="flex justify-end">
          <button disabled={pending} className="btn-primary">{pending ? "Making…" : "Make account"}</button>
        </div>
      </form>

      <div className="card divide-y divide-slate-100">
        <div className="p-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, username or branch" className="input" />
        </div>
        {shown.map((a) => <AccountLine key={a.id} account={a} />)}
        {shown.length === 0 && <p className="p-5 text-sm text-slate-500">No accounts found.</p>}
      </div>
    </div>
  );
}

function AccountLine({ account: a }: { account: AccountRow }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="px-5 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{a.full_name}</span>
        <span className="text-slate-500">{a.username}</span>
        <span className="text-xs text-slate-500">{a.role}{a.branch ? ` · ${a.branch}` : ""}</span>
        <span className="flex-1" />
        {note && <span className={`text-xs ${note.error ? "text-rose-600" : "text-emerald-700"}`}>{note.text}</span>}
        <button type="button" onClick={() => { setOpen(!open); setNote(null); setPassword(""); }} className="text-xs font-medium text-slate-500 hover:text-slate-900">
          {open ? "Cancel" : "Reset password"}
        </button>
      </div>
      {open && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setNote(null);
            start(async () => {
              const r = await resetPassword(a.id, password);
              if (r.error) setNote({ error: true, text: r.error });
              else {
                setNote({ error: false, text: "Password changed" });
                setOpen(false);
                setPassword("");
              }
            });
          }}
        >
          <input value={password} onChange={(e) => setPassword(e.target.value)} required minLength={MIN_PASSWORD} autoComplete="new-password" placeholder="New password" className="input flex-1" />
          <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save"}</button>
        </form>
      )}
    </div>
  );
}
