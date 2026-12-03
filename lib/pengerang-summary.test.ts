import { describe, expect, it } from "vitest";
import { fmtClock, fmtKm, fmtRM, grossMargin, grossProfit, materialsValue, meterOut, parseCost, transportCharge, tripSpans } from "./pengerang-summary";

const sand = { item_code: "102000111", description: "PASIR KASAR", amount: 160 };
const cement = { item_code: "101000101", description: "CEMENT (50KG/BAG)", amount: 98 };
const transport = { item_code: "109000001", description: "TRANSPORT CHARGES", amount: 12 };

describe("transportCharge", () => {
  it("is the transport line's amount", () => {
    expect(transportCharge([sand, cement, transport])).toBe(12);
  });
  it("is FREE without a transport line, or when it's 0", () => {
    expect(transportCharge([sand, cement])).toBe("FREE");
    expect(transportCharge([sand, { ...transport, amount: 0 }])).toBe("FREE");
  });
  it("is unknown when the transport line has no amount yet", () => {
    expect(transportCharge([sand, { ...transport, amount: null }])).toBeNull();
  });
});

describe("materialsValue", () => {
  it("is the DO subtotal minus transport charges", () => {
    expect(materialsValue(270, [sand, cement, transport])).toBe(258);
    expect(materialsValue(258, [sand, cement])).toBe(258);
  });
  it("adds up the other lines when there's no DO subtotal", () => {
    expect(materialsValue(null, [sand, cement, transport])).toBe(258);
  });
  it("is unknown without amounts", () => {
    expect(materialsValue(null, [{ ...sand, amount: null }])).toBeNull();
    expect(materialsValue(null, [])).toBeNull();
  });
});

describe("gross profit and margin", () => {
  it("matches the sheet: 274.00 − 195.20 = 78.80, 40.37% of cost", () => {
    const gp = grossProfit(274, 195.2);
    expect(gp).toBe(78.8);
    expect(grossMargin(gp, 195.2)!.toFixed(2)).toBe("40.37");
  });
  it("is blank until the cost is keyed in, and no margin on a 0 cost", () => {
    expect(grossProfit(274, null)).toBeNull();
    expect(grossMargin(274, 0)).toBeNull();
  });
});

describe("parseCost", () => {
  it("reads amounts with or without RM and commas", () => {
    expect(parseCost("195.20")).toBe(195.2);
    expect(parseCost("RM1,703.59")).toBe(1703.59);
    expect(parseCost("  ")).toBeNull();
  });
  it("rejects anything else", () => {
    expect(() => parseCost("abc")).toThrow(/cost/);
    expect(() => parseCost("1.234")).toThrow(/cost/);
    expect(() => parseCost("-5")).toThrow(/cost/);
  });
});

describe("formats", () => {
  it("formats money, km and clock times like the sheet", () => {
    expect(fmtRM(2250.7)).toBe("RM2,250.70");
    expect(fmtRM(null)).toBe("");
    expect(fmtKm(308807)).toBe("308807.00");
    expect(fmtClock("2026-11-01T01:07:00Z")).toBe("9.07"); // 9:07am MY
    expect(fmtClock("2026-11-01T05:45:00Z")).toBe("1.45"); // 1:45pm MY
    expect(fmtClock("2026-11-01T04:00:00Z")).toBe("12.00");
  });
});

describe("meterOut", () => {
  it("takes the lorry's previous reading, chaining trip to trip and across drivers", () => {
    const out = meterOut(
      [
        { key: "t2", lorry: "L56", back_at: "2026-11-01T02:22:00Z", km: 308817 },
        { key: "t1", lorry: "L56", back_at: "2026-11-01T01:43:00Z", km: 308809 },
        { key: "s1", lorry: "L63", back_at: "2026-11-01T02:10:00Z", km: 307151 },
        { key: "t3", lorry: "L56", back_at: null, km: null }, // still out
      ],
      new Map([["L56", 308807]]),
    );
    expect(out.get("t1")).toBe(308807);
    expect(out.get("t2")).toBe(308809);
    expect(out.get("t3")).toBe(308817);
    expect(out.get("s1")).toBeNull(); // no earlier reading of lorry 63
  });
});

describe("tripSpans", () => {
  it("spans each trip's rows from its first row, including a trip at the end", () => {
    expect(tripSpans([{ trip: "a" }, { trip: "a" }, { trip: "b" }, { trip: "c" }, { trip: "c" }, { trip: "c" }])).toEqual([2, 0, 1, 3, 0, 0]);
    expect(tripSpans([])).toEqual([]);
  });
});
