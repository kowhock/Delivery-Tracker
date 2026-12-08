import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Supabase with the service role key: it passes every database rule, and it is the only key that can
 * make logins and set passwords. Server only: use it solely in app/actions/accounts.ts, after
 * canManageAccounts has passed. Never import it in a client component or put the key in NEXT_PUBLIC_.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const NO_SERVICE_KEY =
  "Making accounts here needs SUPABASE_SERVICE_ROLE_KEY on the server (see README). Until then, use Supabase → Authentication → Users.";
