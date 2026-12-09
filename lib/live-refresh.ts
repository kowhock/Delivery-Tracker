/**
 * When an office page reloads after a live update (components/RealtimeRefresh.tsx). Every open page used
 * to reload about 1 s after any change, all at once; on 2026-12-09 that helped fill the database's
 * connections (504s). Now:
 * - each page waits a random 2–6 s, so ten open pages don't all hit the database in the same second;
 * - at most one reload per page every 15 s: a burst of changes (a sync saving 30 DOs) is one reload;
 * - a page nobody has touched for 10 minutes stops reloading until someone does.
 * The user's own changes don't wait: their actions refresh their own page directly (revalidatePath).
 */
export const JITTER_MIN_MS = 2_000;
export const JITTER_MAX_MS = 6_000;
export const MIN_GAP_MS = 15_000;
export const IDLE_MS = 10 * 60_000;

/** How long to wait before reloading for a change heard at `now`. `rand`: 0..1 (Math.random). */
export function refreshDelay(now: number, lastRefreshAt: number, rand: number): number {
  const jitter = JITTER_MIN_MS + rand * (JITTER_MAX_MS - JITTER_MIN_MS);
  return Math.max(jitter, lastRefreshAt + MIN_GAP_MS - now);
}

/** Nobody has used the page for IDLE_MS: live updates pause until they do. */
export function isIdle(now: number, lastActiveAt: number): boolean {
  return now - lastActiveAt >= IDLE_MS;
}
