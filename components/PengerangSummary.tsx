"use client";

import { useState, useTransition } from "react";
import { setDoCost } from "@/app/actions";
import { fmtClock, fmtKm, fmtRM, grossMargin, grossProfit, parseCost, round2, tripSpans, type SummaryRow } from "@/lib/pengerang-summary";
import { summarySheet } from "@/lib/pengerang-summary-excel";

/**
 * Pengerang's summary trip form (the sheet SummaryTrip), A4 landscape: one row per DO. Cost is keyed in
 * here by the office (saves when you leave the box); gross profit and margin follow it. The trip's lorry
 * meter readings, mileage and times are merged over its DOs. GPS, fuel oil record, main goods and remark
 * stay blank to fill in by hand.
 */
export function PengerangSummary({ rows, from, to, title }: { rows: SummaryRow[]; from: string; to: string; title: string }) {
  const [costs, setCosts] = useState<Record<string, number | null>>(() => Object.fromEntries(rows.map((r) => [r.id, r.cost])));
  const [busy, setBusy] = useState(false);
  const cost = (r: SummaryRow) => costs[r.id] ?? null;

  // Rows of one trip sit together: the first one carries the merged cells, spanning the rest.
  const span = tripSpans(rows);
  const firsts = rows.filter((_, i) => span[i] > 0);
  const mileage = (r: SummaryRow) => (r.meterOut != null && r.meterIn != null ? round2(r.meterIn - r.meterOut) : null);

  const totalMaterials = round2(rows.reduce((s, r) => s + (r.materials ?? 0), 0));
  const totalCost = round2(rows.reduce((s, r) => s + (cost(r) ?? 0), 0));
  const totalGp = round2(rows.reduce((s, r) => s + (grossProfit(r.materials, cost(r)) ?? 0), 0));
  const totalMileage = round2(firsts.reduce((s, r) => s + (mileage(r) ?? 0), 0));
  const pct = (n: number | null) => (n == null ? "" : `${n.toFixed(2)}%`);
  const charge = (r: SummaryRow) => (r.charges === "FREE" ? "FREE" : fmtRM(r.charges));
  const dotted = (iso: string) => iso.split("-").reverse().join(".");
  const missingAmounts = rows.filter((r) => r.materials == null || r.charges == null).length;
  const noCost = rows.filter((r) => cost(r) == null).length;

  async function exportExcel() {
    setBusy(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      summarySheet(wb.addWorksheet("Summary"), rows, costs);
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `Summary Trip - ${title} - ${from} to ${to}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setBusy(false);
    }
  }

  const c = "border border-black px-1 py-0.5 whitespace-nowrap";
  const h = `${c} text-center font-bold align-middle`;
  const money = `${c} text-rose-600`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="mr-auto text-sm text-slate-500">
          Pengerang summary · key in each DO&apos;s cost; it saves when you leave the box.
          {noCost > 0 && <span className="ml-1 text-amber-700">{noCost} DO{noCost > 1 ? "s have" : " has"} no cost yet.</span>}
          {missingAmounts > 0 && (
            <span className="ml-1 text-amber-700">
              {missingAmounts} DO{missingAmounts > 1 ? "s have" : " has"} no amounts from AutoCount yet (they come with the next sync).
            </span>
          )}
        </span>
        <button type="button" onClick={() => window.print()} className="btn-secondary">PDF / Print</button>
        <button type="button" disabled={busy} onClick={exportExcel} className="btn-primary">{busy ? "Exporting…" : "Excel"}</button>
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <div className="trip-page pr-trip-page w-max min-w-full bg-white p-3 text-[10px] leading-tight text-black shadow print:w-full print:p-0 print:text-[7px] print:shadow-none">
          <p className="mb-1 font-bold">{title} · {dotted(from)} – {dotted(to)}</p>
          <table className="border-collapse">
            <thead>
              <tr>
                <th colSpan={6} />
                <th className="whitespace-nowrap text-center font-bold">Exclude GST 不包括 GST</th>
                <th colSpan={13} />
              </tr>
              <tr>
                <th rowSpan={2} className={h}>Date</th>
                <th rowSpan={2} className={`${h} whitespace-normal`}>Customer or Company<br />Name</th>
                <th rowSpan={2} className={h}>Driver Name</th>
                <th rowSpan={2} className={h}>Lorry No.</th>
                <th rowSpan={2} className={h}>Delivery Location</th>
                <th rowSpan={2} className={h}>D.O. No.</th>
                <th rowSpan={2} className={`${h} bg-yellow-300 print:bg-yellow-300`}>Materials Value<br />Amount (RM)</th>
                <th rowSpan={2} className={h}>COST</th>
                <th rowSpan={2} className={h}>Gross Profit</th>
                <th rowSpan={2} className={h}>Gross Profit Margin</th>
                <th colSpan={2} className={h}>Lorry Meter Reading</th>
                <th className={h}>Millage</th>
                <th className={h} />
                <th colSpan={2} className={h}>Time</th>
                <th rowSpan={2} className={h}>Charges</th>
                <th rowSpan={2} className={h}>Fuel oil<br />record</th>
                <th rowSpan={2} className={h}>Main goods</th>
                <th rowSpan={2} className={h}>Remark</th>
              </tr>
              <tr>
                <th className={h}>Out</th>
                <th className={h}>In</th>
                <th className={h}>(KM)</th>
                <th className={h}>(GPS)</th>
                <th className={h}>Out</th>
                <th className={h}>In</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={20} className={`${c} py-4 text-center text-slate-500`}>No deliveries on these days.</td></tr>
              )}
              {rows.map((r, i) => {
                const gp = grossProfit(r.materials, cost(r));
                const n = span[i];
                const merged = (v: string) => n > 0 && <td rowSpan={n} className={`${c} text-center align-middle`}>{v}</td>;
                return (
                  <tr key={r.id}>
                    <td className={c}>{dotted(r.date)}</td>
                    <td className={`${c} max-w-[46mm] truncate`} title={r.customer}>{r.customer}</td>
                    <td className={`${c} text-center uppercase`}>{r.driver}</td>
                    <td className={`${c} text-center`}>{r.lorryNo}</td>
                    <td className={`${c} max-w-[34mm] truncate uppercase`} title={r.location}>{r.location}</td>
                    <td className={c}>{r.doNo}</td>
                    <td className={`${money} font-semibold`}>{fmtRM(r.materials)}</td>
                    <td className={`${money} p-0`}>
                      <CostBox row={r} value={cost(r)} onSaved={(v) => setCosts((x) => ({ ...x, [r.id]: v }))} />
                    </td>
                    <td className={money}>{fmtRM(gp)}</td>
                    <td className={`${c} text-sky-700`}>{pct(grossMargin(gp, cost(r)))}</td>
                    {merged(fmtKm(r.meterOut))}
                    {merged(fmtKm(r.meterIn))}
                    {merged(fmtKm(mileage(r)))}
                    {n > 0 && <td rowSpan={n} className={c} />}
                    {merged(fmtClock(r.timeOut))}
                    {merged(fmtClock(r.timeIn))}
                    <td className={`${c} text-center`}>{charge(r)}</td>
                    <td className={c} /><td className={c} /><td className={c} />
                  </tr>
                );
              })}
              <tr className="font-semibold">
                <td colSpan={5} />
                <td className="px-1 text-right">Total Amount:</td>
                <td className="px-1 text-rose-600">{fmtRM(totalMaterials)}</td>
                <td className="px-1 text-rose-600">{fmtRM(totalCost)}</td>
                <td className="px-1 text-rose-600">{fmtRM(totalGp)}</td>
                <td className="px-1 text-sky-700">{pct(grossMargin(totalGp, totalCost))}</td>
                <td colSpan={2} />
                <td className="px-1 text-center">{fmtKm(totalMileage)}</td>
                <td colSpan={7} />
              </tr>
            </tbody>
          </table>

          <table className="mt-6 w-full border-collapse">
            <tbody>
              <tr><th className="border border-black bg-yellow-300 py-0.5 text-center font-bold print:bg-yellow-300">REMARK &quot;</th></tr>
              {[0, 1, 2].map((k) => <tr key={k}><td className="h-[15px] border border-black" /></tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** The office's cost for one DO: saves when you leave the box (or press Enter). Amber = not saved, red = failed. */
function CostBox({ row, value, onSaved }: { row: SummaryRow; value: number | null; onSaved: (v: number | null) => void }) {
  // "1,703.59": typed back in, parseCost reads the commas.
  const shown = value == null ? "" : fmtRM(value).replace("RM", "");
  const [text, setText] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!row.canEditCost) return <span className="block px-1 py-0.5">{fmtRM(value)}</span>;
  const dirty = text.trim() !== shown;
  const save = () => {
    if (!dirty || pending) return;
    setError(null);
    let parsed: number | null;
    try {
      parsed = parseCost(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not a cost");
      return;
    }
    start(async () => {
      try {
        const saved = await setDoCost(row.id, parsed == null ? "" : String(parsed));
        onSaved(saved);
        setText(saved == null ? "" : fmtRM(saved).replace("RM", ""));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save");
      }
    });
  };
  return (
    <span className="flex items-center px-1">
      {text.trim() && <span>RM</span>}
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => {
          setError(null);
          setText(e.target.value);
        }}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        placeholder="key in"
        title={error ? `Not saved: ${error}` : pending ? "Saving…" : dirty ? "Not saved yet — leave the box to save" : `Cost of ${row.doNo}`}
        aria-label={`Cost of ${row.doNo}`}
        aria-invalid={!!error}
        className={`w-[17mm] bg-transparent py-0.5 text-rose-600 outline-none placeholder:text-slate-300 focus:bg-brand-50 print:placeholder:text-transparent ${
          error ? "bg-rose-100" : dirty || pending ? "bg-amber-50" : ""
        }`}
      />
    </span>
  );
}
