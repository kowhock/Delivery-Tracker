"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient, NO_SERVICE_KEY } from "@/lib/supabase/admin";
import { branchValue, canManageAccounts, isRole, loginEmail, normalizeUsername, passwordError, usernameError } from "@/lib/accounts";

// ---------- Accounts (Admin access → Accounts) ------------------------
// Only admins with every branch (canManageAccounts). Checked here on the server, not just on screen.

const NOT_ALLOWED = "Only an admin with every branch can make accounts or reset passwords.";
const ACCESS_PAGE = "/deliveries/special/access";

/** Makes a login ("ali" signs in as ali@khdelivery.my, already confirmed) and fills in its profile. */
export async function createAccount(_prev: { error?: string; done?: string } | undefined, formData: FormData): Promise<{ error?: string; done?: string }> {
  const { profile } = await requireAdmin();
  if (!canManageAccounts(profile)) return { error: NOT_ALLOWED };

  const username = normalizeUsername(String(formData.get("username") ?? ""));
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("full_name") ?? "").trim();
  const role = formData.get("role");
  const branch = branchValue(formData.getAll("branch").map(String));
  const err =
    usernameError(username) ?? passwordError(password) ?? (!fullName ? "Type a display name." : null) ??
    (!isRole(role) ? "Pick a role." : null) ?? ("error" in branch ? branch.error : null);
  if (err) return { error: err };
  if (!isRole(role) || "error" in branch) return { error: "Check the form." }; // narrows the types; already checked above

  const admin = createAdminClient();
  if (!admin) return { error: NO_SERVICE_KEY };

  const { data, error } = await admin.auth.admin.createUser({
    email: loginEmail(username),
    password,
    email_confirm: true, // never emailed: signs in at once
    user_metadata: { full_name: fullName, role }, // read by handle_new_user when it makes the profile
  });
  if (error || !data.user) {
    if (error?.code === "email_exists" || /already/i.test(error?.message ?? "")) return { error: `Username ${username} is already taken.` };
    return { error: error?.message ?? "Could not make the account." };
  }

  // The trigger made the profile; this sets the rest (upsert in case the trigger is missing).
  const { error: pErr } = await admin.from("profiles").upsert({
    id: data.user.id,
    full_name: fullName,
    real_name: String(formData.get("real_name") ?? "").trim() || null,
    phone: String(formData.get("phone") ?? "").trim() || null,
    role,
    branch: branch.branch,
  });
  if (pErr) {
    // Don't leave a login behind without its profile details: take it away and say so.
    await admin.auth.admin.deleteUser(data.user.id);
    return { error: `Account not made: ${pErr.message}` };
  }
  revalidatePath(ACCESS_PAGE);
  return { done: `${fullName} can now sign in as ${username}.` };
}

/** Sets a new password for someone who forgot theirs (they aren't emailed). */
export async function resetPassword(profileId: string, password: string): Promise<{ error?: string }> {
  const { profile } = await requireAdmin();
  if (!canManageAccounts(profile)) return { error: NOT_ALLOWED };
  const err = passwordError(password);
  if (err) return { error: err };
  const admin = createAdminClient();
  if (!admin) return { error: NO_SERVICE_KEY };
  const { data: target } = await admin.from("profiles").select("id").eq("id", profileId).maybeSingle();
  if (!target) return { error: "That account wasn't found." };
  const { error } = await admin.auth.admin.updateUserById(profileId, { password });
  if (error) return { error: error.message };
  return {};
}
