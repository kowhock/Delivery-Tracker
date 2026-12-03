import type { Worksheet } from "exceljs";
import { fmtClock, grossMargin, grossProfit, round2, type SummaryRow } from "./pengerang-summary";


const COLS = ["Date", "Customer or Company Name", "Driver Name", "Lorry No.", "Delivery Location", "D.O. No.", "Materials Value Amount (RM)", "COST", "Gross Profit", "Gross Profit Margin", "Out", "In", "(KM)", "(GPS)", "Out", "In", "Charges", "Fuel oil record", "Main goods", "Remark"];
const WIDTHS = [11, 28, 11, 8, 18, 16, 14, 12, 12, 12, 11, 11, 9, 7, 7, 7, 10, 9, 10, 10];

/** The Pengerang summary as an Excel sheet, laid out like SummaryTrip (A4 landscape, trips merged). */
export function summarySheet(ws: Worksheet, rows: SummaryRow[], costs: Record<string, number | null>) {
  const thin = { style: "thin" as const };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const red = { color: { argb: "FFE11D48" } };
  const blue = { color: { argb: "FF0369A1" } };
  const yellow = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFDE047" } };
  ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } };
  ws.columns = WIDTHS.map((width) => ({ width }));
  const col = (i: number) => String.fromCharCode(65 + i); // A…T

  ws.getCell("G1").value = "Exclude GST 不包括 GST";
  ws.getCell("G1").alignment = { horizontal: "center" };
  // Two header rows; the grouped columns get their group name above.
  COLS.forEach((name, i) => {
    const grouped = i >= 10 && i <= 15;
    if (!grouped) ws.mergeCells(`${col(i)}2:${col(i)}3`);
    ws.getCell(`${col(i)}${grouped ? 3 : 2}`).value = name;
  });
  ws.mergeCells("K2:L2");
  ws.getCell("K2").value = "Lorry Meter Reading";
  ws.getCell("M2").value = "Millage";
  ws.mergeCells("O2:P2");
  ws.getCell("O2").value = "Time";
  for (const r of [2, 3])
    for (let i = 0; i < COLS.length; i++) {
      const x = ws.getCell(`${col(i)}${r}`);
      x.font = { bold: true, size: 9 };
      x.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      x.border = border;
    }
  ws.getCell("G2").fill = yellow;

  const first = 4;
  rows.forEach((r, k) => {
    const n = first + k;
    const c = costs[r.id] ?? null;
    const gp = grossProfit(r.materials, c);
    const margin = grossMargin(gp, c);
    const values: (string | number | null)[] = [
      r.date.split("-").reverse().join("."), r.customer, r.driver.toUpperCase(), r.lorryNo, r.location.toUpperCase(), r.doNo,
      r.materials, c, gp, margin == null ? null : margin / 100,
      r.meterOut, r.meterIn, r.meterOut != null && r.meterIn != null ? round2(r.meterIn - r.meterOut) : null, null,
      fmtClock(r.timeOut), fmtClock(r.timeIn), r.charges === "FREE" ? "FREE" : r.charges, null, null, null,
    ];
    values.forEach((v, i) => {
      const x = ws.getCell(`${col(i)}${n}`);
      x.value = v;
      x.border = border;
      x.font = { size: 9, ...(i >= 6 && i <= 8 ? red : i === 9 ? blue : {}) };
      x.alignment = { vertical: "middle", horizontal: i >= 10 && i <= 16 ? "center" : "left" };
      if ((i >= 6 && i <= 8) || i === 16) x.numFmt = '"RM"#,##0.00';
      if (i === 9) x.numFmt = "0.00%";
      if (i >= 10 && i <= 12) x.numFmt = "0.00";
    });
  });
  // One trip's meter readings, mileage, GPS and times: merged over its rows.
  for (let k = 0; k < rows.length; ) {
    let e = k;
    while (e + 1 < rows.length && rows[e + 1].trip === rows[k].trip) e++;
    if (e > k) for (const i of [10, 11, 12, 13, 14, 15]) ws.mergeCells(`${col(i)}${first + k}:${col(i)}${first + e}`);
    k = e + 1;
  }

  const t = first + rows.length;
  const sum = (i: number) => (rows.length ? { formula: `SUM(${col(i)}${first}:${col(i)}${t - 1})` } : 0);
  ws.getCell(`F${t}`).value = "Total Amount:";
  ws.getCell(`F${t}`).alignment = { horizontal: "right" };
  for (const i of [6, 7, 8, 12]) {
    const x = ws.getCell(`${col(i)}${t}`);
    x.value = sum(i);
    x.font = { bold: true, size: 9, ...(i <= 8 ? red : {}) };
    x.numFmt = i === 12 ? "0.00" : '"RM"#,##0.00';
  }
  const m = ws.getCell(`J${t}`);
  m.value = { formula: `IF(H${t}=0,"",I${t}/H${t})` };
  m.numFmt = "0.00%";
  m.font = { bold: true, size: 9, ...blue };

  const rr = t + 3;
  ws.mergeCells(`A${rr}:T${rr}`);
  ws.getCell(`A${rr}`).value = 'REMARK "';
  ws.getCell(`A${rr}`).font = { bold: true, size: 9 };
  ws.getCell(`A${rr}`).alignment = { horizontal: "center" };
  ws.getCell(`A${rr}`).fill = yellow;
  for (let k = 0; k <= 3; k++) for (let i = 0; i < COLS.length; i++) ws.getCell(`${col(i)}${rr + k}`).border = border;
}
