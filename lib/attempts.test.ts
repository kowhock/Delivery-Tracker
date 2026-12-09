import { describe, expect, it } from "vitest";
import { attemptEarns, attemptPoints, failedAttempts } from "./attempts";
import { withTripPoints } from "./commission";

describe("attemptPoints", () => {
  it("earns the DO's points by default", () => {
    expect(attemptPoints(null, 3, false)).toEqual({ points: 3, points_manual: false });
    expect(attemptPoints(null, 5, true)).toEqual({ points: 5, points_manual: true });
    expect(attemptPoints(null, null, false)).toEqual({ points: null, points_manual: false });
  });

  it("earns what staff keyed in for the attempt", () => {
    expect(attemptPoints(0, 3, false)).toEqual({ points: 0, points_manual: true });
    expect(attemptPoints(0, null, false)).toEqual({ points: 0, points_manual: true });
    expect(attemptPoints(1, 3, false)).toEqual({ points: 1, points_manual: true });
  });

  it("keyed-in points aren't cut by the trip rule", () => {
    const base = { driver_id: "d1", delivery_date: "2026-11-20", trip_no: 1 };
    const rows = withTripPoints([
      { id: "do", ...base, points: 3, points_manual: false },
      { id: "attempt", ...base, ...attemptPoints(2, 3, false) },
    ]);
    expect(rows.find((r) => r.id === "attempt")!.points).toBe(2);
  });

  it("a zeroed attempt doesn't take the trip's full-points slot", () => {
    const base = { driver_id: "d1", delivery_date: "2026-11-20", trip_no: 1 };
    const rows = withTripPoints([
      { id: "attempt", ...base, ...attemptPoints(0, 3, false) },
      { id: "do", ...base, points: 2, points_manual: false },
    ]);
    expect(rows.find((r) => r.id === "attempt")!.points).toBe(0);
    expect(rows.find((r) => r.id === "do")!.points).toBe(2); // still the full one, not cut to 1
  });

  it("failed then redelivered on another day: only the redelivery counts", () => {
    const rows = withTripPoints([
      { id: "attempt", driver_id: "d1", delivery_date: "2026-11-19", trip_no: 1, ...attemptPoints(0, 3, false) },
      { id: "do", driver_id: "d1", delivery_date: "2026-11-20", trip_no: 1, points: 3, points_manual: false },
    ]);
    expect(rows.reduce((s, r) => s + (r.points ?? 0), 0)).toBe(3);
  });
});

describe("attemptEarns", () => {
  it("earns while the DO is live", () => {
    expect(attemptEarns(false, false)).toBe(true);
    expect(attemptEarns(false, true)).toBe(true); // cancel undone: earns again
  });

  it("still earns after the DO is cancelled (CN), unless its points were taken away on cancel", () => {
    expect(attemptEarns(true, false)).toBe(true);
    expect(attemptEarns(true, true)).toBe(false);
  });
});

describe("failedAttempts when the read fails", () => {
  // A query chain that ends in { data: null, error } (e.g. the database is busy: PGRST003 / 504).
  const failing = () => {
    const q: Record<string, unknown> = {};
    for (const m of ["from", "select", "in", "gte", "lte"]) q[m] = () => q;
    q.order = async () => ({ data: null, error: { message: "Timed out acquiring connection from connection pool." } });
    return q as unknown as Parameters<typeof failedAttempts>[0];
  };
  it("returns none by default (staff pages, as before)", async () => {
    expect(await failedAttempts(failing(), ["d1"], "2026-12-09", "2026-12-09")).toEqual([]);
  });
  it("throws with throwOnError, so the driver page can say it couldn't load instead of 0 points", async () => {
    await expect(failedAttempts(failing(), ["d1"], "2026-12-09", "2026-12-09", { throwOnError: true })).rejects.toThrow(/connection pool/);
  });
});
