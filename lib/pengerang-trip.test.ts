import { describe, expect, it } from "vitest";
import { cementBags, isPengerang, kmWarning, parseKm, tripRows } from "./pengerang-trip";

describe("isPengerang", () => {
  it("is true when the branch list includes PR", () => {
    expect(isPengerang("PR")).toBe(true);
    expect(isPengerang(" pr ")).toBe(true);
    expect(isPengerang("KS,PR")).toBe(true);
  });
  it("is false for other branches and none", () => {
    expect(isPengerang("PT")).toBe(false);
    expect(isPengerang("ALL")).toBe(false);
    expect(isPengerang(null)).toBe(false);
  });
});

describe("cementBags", () => {
  it("adds up cement sold by the bag", () => {
    expect(
      cementBags([
        { description: "CEMENT (50KG/BAG)", uom: "BAG", qty: 40 },
        { description: "CEMENT (50KG/BAG)", uom: "BAG", qty: 10 },
        { description: "TRANSPORT CHARGES", uom: "TRIP", qty: 1 },
      ]),
    ).toBe(50);
  });
  it("skips cement bricks, pillars, pails, white cement by the KG and other bagged goods", () => {
    expect(
      cementBags([
        { description: "CEMENT BRICK", uom: "NOS", qty: 500 },
        { description: '4" X 4" X 12FT CEMENT PILLAR', uom: "PCS", qty: 2 },
        { description: "CEMENT PAIL YELLOW - SMALL (25PCS/BUNDLE)", uom: "PCS", qty: 3 },
        { description: "WHITE CEMENT (25KG/BAG)", uom: "KG", qty: 25 },
        { description: "PASIR HALUS - BAG", uom: "BAG", qty: 5 },
      ]),
    ).toBe(0);
  });
  it("is 0 with no items", () => {
    expect(cementBags(undefined)).toBe(0);
  });
});

describe("parseKm", () => {
  it("reads digits, ignoring spaces and commas", () => {
    expect(parseKm("7353472")).toBe(7353472);
    expect(parseKm(" 7,353,472 ")).toBe(7353472);
  });
  it("rejects empty or non-numbers", () => {
    expect(() => parseKm("")).toThrow(/KM/);
    expect(() => parseKm("12a")).toThrow(/KM/);
    expect(() => parseKm("1.5")).toThrow(/KM/);
  });
});

describe("tripRows", () => {
  const line = (tripNo: number, doNo: string) => ({ tripNo, id: doNo, debtor: "P01", doNo, location: "A", cement: null });
  const t = (iso: string | null) => (iso ? iso.slice(11, 16) : "");
  it("stacks a trip's DOs in one row with its shared out / back / KM, in trip order", () => {
    const rows = tripRows([line(2, "C"), line(1, "A"), line(1, "B")], [{ trip_no: 1, out_at: "2026-12-02T10:14:00Z", back_at: "2026-12-02T11:55:00Z", km: 7353472 }], t);
    expect(rows.map((r) => r.tripNo)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ out: "10:14", back: "11:55", km: "7353472" });
    expect(rows[0].lines.map((l) => l.doNo)).toEqual(["A", "B"]);
    expect(rows[1]).toMatchObject({ out: "", back: "", km: "" });
  });
  it("keeps a timed trip whose DOs were all moved away", () => {
    const rows = tripRows([], [{ trip_no: 3, out_at: "2026-12-02T09:00:00Z", back_at: null, km: null }], t);
    expect(rows).toEqual([{ tripNo: 3, lines: [], out: "09:00", back: "", km: "" }]);
  });
});

describe("kmWarning", () => {
  it("is fine without an earlier reading, or a normal trip", () => {
    expect(kmWarning(634582, null)).toBeNull();
    expect(kmWarning(634610, 634582)).toBeNull();
    expect(kmWarning(634582, 634582)).toBeNull();
  });
  it("asks to check a reading lower than last time, or far too high", () => {
    expect(kmWarning(634500, 634582)).toMatch(/lower than this lorry's last reading \(634,582\)/);
    expect(kmWarning(6234848, 634582)).toMatch(/5,600,266 km more/);
  });
});
