import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { summarySheet } from "./pengerang-summary-excel";
import type { SummaryRow } from "./pengerang-summary";

const row = (id: string, trip: string, materials: number, cost: number | null, charges: SummaryRow["charges"]): SummaryRow => ({
  id, date: "2026-11-01", customer: "CASH SALES (PENGERANG)", driver: "Ramlee", lorryNo: "56", location: "Punggai", doNo: `PRDO-${id}`,
  materials, cost, charges, trip, meterOut: 308817, meterIn: 308845, timeOut: "2026-11-01T02:39:00Z", timeIn: "2026-11-01T04:00:00Z", canEditCost: true,
});

describe("summarySheet", () => {
  it("writes one row per DO, merges a trip's meter and time cells, and totals", async () => {
    const wb = new ExcelJS.Workbook();
    const rows = [row("1", "t1", 248, 162, 25), row("2", "t1", 2250.7, 1703.59, "FREE"), row("3", "t2", 480, null, 25)];
    const ws = wb.addWorksheet("Summary");
    summarySheet(ws, rows, Object.fromEntries(rows.map((r) => [r.id, r.cost])));
    const back = await new ExcelJS.Workbook().xlsx.load(await wb.xlsx.writeBuffer());
    const s = back.getWorksheet("Summary")!;
    expect(s.getCell("A4").value).toBe("01.11.2026");
    expect(s.getCell("C4").value).toBe("RAMLEE");
    expect(s.getCell("E4").value).toBe("PUNGGAI");
    expect(s.getCell("I4").value).toBe(86);
    expect(s.getCell("J4").value).toBeCloseTo(0.5309, 4);
    expect(s.getCell("K4").value).toBe(308817);
    expect(s.getCell("M4").value).toBe(28);
    expect(s.getCell("O4").value).toBe("10.39");
    expect(s.getCell("P4").value).toBe("12.00");
    expect(s.getCell("Q5").value).toBe("FREE");
    expect(s.getCell("H6").value).toBeNull(); // no cost yet
    expect(s.getCell("I6").value).toBeNull();
    expect(s.getCell("K5").isMerged).toBe(true); // trip t1 spans rows 4–5
    expect((s.getCell("G7").value as { formula: string }).formula).toBe("SUM(G4:G6)");
    expect(s.getCell("F7").value).toBe("Total Amount:");
  });
});
