import { describe, expect, it } from "vitest";
import { countByDay, monthGrid, partOfDay, pickDay, pickMonth, shiftMonth } from "./calendar";

describe("dashboard calendar", () => {
  it("picks the month from the URL, else today's", () => {
    expect(pickMonth("2026-11", "2026-12-09")).toBe("2026-11");
    expect(pickMonth(undefined, "2026-12-09")).toBe("2026-12");
    expect(pickMonth("2026-13", "2026-12-09")).toBe("2026-12");
    expect(pickMonth("junk", "2026-12-09")).toBe("2026-12");
  });

  it("only keeps a real day inside the month", () => {
    expect(pickDay("2026-12-09", "2026-12")).toBe("2026-12-09");
    expect(pickDay("2026-11-30", "2026-12")).toBeNull();
    expect(pickDay("2026-02-30", "2026-02")).toBeNull();
    expect(pickDay(undefined, "2026-12")).toBeNull();
  });

  it("moves across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("lays a month out in Monday-first weeks", () => {
    const weeks = monthGrid("2026-12"); // 1 Dec 2026 is a Tuesday, 31 Dec a Thursday
    expect(weeks[0][0]).toBe("2026-11-30");
    expect(weeks[0][1]).toBe("2026-12-01");
    expect(weeks.at(-1)!.at(-1)).toBe("2027-01-03");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks).toHaveLength(5);
    // February 2027 starts on a Monday and fills exactly 4 weeks.
    expect(monthGrid("2027-02")).toHaveLength(4);
  });

  it("counts DOs per day and status", () => {
    const c = countByDay([
      { delivery_date: "2026-12-09", status: "assigned" },
      { delivery_date: "2026-12-09", status: "delivered" },
      { delivery_date: "2026-12-09", status: "delivered" },
      { delivery_date: "2026-12-10", status: "pending" },
    ]);
    expect(c["2026-12-09"]).toEqual({ total: 3, assigned: 1, delivered: 2 });
    expect(c["2026-12-10"]).toEqual({ total: 1, pending: 1 });
  });

  it("greets by the time of day", () => {
    expect(partOfDay(9)).toBe("morning");
    expect(partOfDay(12)).toBe("afternoon");
    expect(partOfDay(19)).toBe("evening");
  });
});
