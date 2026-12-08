/**
 * Login accounts made from Admin access → Accounts (app/actions/accounts.ts), without opening Supabase.
 * Plain rules only, so they can be unit tested; the actions do the Supabase calls.
 */
import { BRANCHES, lockedBranches } from "./branches";
import type { Role } from "./types";

/** Username accounts are Supabase users with the email "<username>@khdelivery.my" (never emailed). */
export const USERNAME_DOMAIN = "khdelivery.my";

/** Supabase's default minimum; the project can require more, and then Supabase's own message is shown. */
export const MIN_PASSWORD = 6;

export const ACCOUNT_ROLES: readonly Role[] = ["driver", "dispatcher", "admin"];
export const isRole = (r: unknown): r is Role => typeof r === "string" && (ACCOUNT_ROLES as readonly string[]).includes(r);

/**
 * Only an admin with every branch (no branch, or "ALL") makes accounts and resets passwords: a new
 * account can be given any role and branch, which a branch's (e.g. a franchise's) admin must not do.
 */
export const canManageAccounts = (p: { role: string; branch: string | null }) => p.role === "admin" && !lockedBranches(p);

/** What signs in: "Ali " → "ali". A full email is kept as typed (lowercased), like the login page does. */
export const normalizeUsername = (raw: string) => raw.trim().toLowerCase();

/** The Supabase email for a username: "ali" → "ali@khdelivery.my"; a full email stays as it is. */
export const loginEmail = (username: string) => (username.includes("@") ? username : `${username}@${USERNAME_DOMAIN}`);

/** The username shown for a login email: "ali@khdelivery.my" → "ali"; any other email is shown whole. */
export const usernameOf = (email: string | null | undefined) => {
  const e = (email ?? "").toLowerCase();
  return e.endsWith(`@${USERNAME_DOMAIN}`) ? e.slice(0, -USERNAME_DOMAIN.length - 1) : e;
};

/** An error message, or null when the username is fine. Letters, numbers, dot, dash and underscore. */
export function usernameError(username: string): string | null {
  if (!username) return "Type a username.";
  if (username.includes("@")) return "Type just the username, without @ (it signs in as that username).";
  if (!/^[a-z0-9._-]{2,40}$/.test(username)) return "Username: 2–40 letters or numbers (dot, dash and _ allowed), no spaces.";
  return null;
}

export function passwordError(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Password needs at least ${MIN_PASSWORD} characters.`;
  if (password.length > 72) return "Password is too long (72 characters at most).";
  return null;
}

/**
 * profiles.branch from the ticked branch codes: none → null (every branch), else "KS,MS".
 * Unknown codes are an error, so nothing the browser sends can save a made-up branch.
 */
export function branchValue(codes: string[]): { branch: string | null } | { error: string } {
  const known = new Set<string>(BRANCHES.map((b) => b.code));
  const picked = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  const bad = picked.find((c) => !known.has(c));
  if (bad) return { error: `Unknown branch ${bad}.` };
  return { branch: picked.length ? picked.join(",") : null };
}
