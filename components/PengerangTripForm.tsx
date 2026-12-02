"use client";

import { PENGERANG_CHECKS, PENGERANG_COMPANY, PENGERANG_ROWS, PENGERANG_TYRES, type PrTripRow } from "@/lib/pengerang-trip";

/**
 * Pengerang's daily trip form (the paper form dailytripform02), A4 landscape. One numbered row per trip,
 * its DOs stacked inside the row (debtor / DO no. / location / cement bags, line by line), sharing the
 * trip's OUT, BACK and KM from the driver app. TIME IN, CASH, opening / GRN / balance cement, the lorry
 * checks and the signatures stay blank to fill in by hand.
 */
export function PengerangTripForm({ date, driver, lorry, rows }: { date: string; driver: string; lorry: string; rows: PrTripRow[] }) {
  const lines = Array.from({ length: Math.max(PENGERANG_ROWS, rows.length) }, (_, i) => rows[i]);
  const totalCement = rows.reduce((s, r) => s + r.lines.reduce((t, l) => t + (l.cement ?? 0), 0), 0);
  const notBack = rows.filter((r) => r.lines.length && !r.back).length;

  const c = "border border-black px-1 align-top";
  const h = `${c} text-center align-middle font-bold`;
  const label = `${c} text-right align-middle font-bold`;
  // Each stacked DO line is one text line high in every column, so a trip's lines stay side by side.
  const line = "h-[15px] truncate leading-[15px]";
  const stack = (r: PrTripRow | undefined, f: (l: PrTripRow["lines"][number]) => React.ReactNode) =>
    r?.lines.map((l) => <div key={l.id} className={line}>{f(l)}</div>);
  // OUT / BACK / KM: once per trip, on its last line (as on the paper form).
  const shared = (v: string | undefined) => <td className="border border-black px-1 align-bottom">{v ? <div className={line}>{v}</div> : null}</td>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="mr-auto text-sm text-slate-500">
          Pengerang daily trip form · OUT, BACK and KM come from the driver app; cement from each DO&apos;s cement bags.
          {notBack > 0 && <span className="ml-1 font-medium text-amber-700">{notBack} trip{notBack > 1 ? "s aren't" : " isn't"} back yet.</span>}
        </span>
        <button type="button" onClick={() => window.print()} className="btn-secondary">
          PDF / Print
        </button>
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <div className="trip-page pr-trip-page mx-auto w-[277mm] bg-white p-3 text-[10px] leading-tight text-black shadow print:p-0 print:shadow-none">
          <h2 className="mb-1 text-center text-[13px] font-bold">{PENGERANG_COMPANY}</h2>
          <table className="w-full table-fixed border-collapse">
            <colgroup>
              <col className="w-[4%]" /><col className="w-[8%]" /><col className="w-[15%]" /><col className="w-[19%]" />
              <col className="w-[6.5%]" /><col className="w-[6.5%]" /><col className="w-[6.5%]" /><col className="w-[11.5%]" />
              <col className="w-[11%]" /><col className="w-[12%]" />
            </colgroup>
            <tbody>
              <tr>
                <td colSpan={8} className={c} />
                <th className={`${c} text-left font-bold`}>DATE:</th>
                <td className={c}>{date.split("-").reverse().join("/")}</td>
              </tr>
              <tr>
                <td colSpan={8} className={c} />
                <th className={`${c} text-left font-bold`}>NAME:</th>
                <td className={`${c} truncate uppercase`}>{driver}</td>
              </tr>
              <tr>
                <td colSpan={4} className={c} />
                <th colSpan={3} className={`${c} text-left font-bold`}>OPENING CEMENT STOCK QUANTITY:</th>
                <td className={c} />
                <th className={`${c} text-left font-bold`}>LORRY NO:</th>
                <td className={`${c} truncate`}>{lorry}</td>
              </tr>
              <tr>
                {["NO", "DEBTOR", "1 TRIP DO. NO", "LOCATION 1 & 2", "TIME IN", "OUT", "BACK", "KM", "CASH", "CEMENT OUT"].map((x) => (
                  <th key={x} className={h}>{x}</th>
                ))}
              </tr>
              {lines.map((r, i) => (
                <tr key={i} className="h-[20px] print:h-[6.5mm]">
                  <td className={`${c} text-center align-middle font-bold`}>{i + 1}</td>
                  <td className={c}>{stack(r, (l) => <span title={l.debtor}>{l.debtor}</span>)}</td>
                  <td className={c}>{stack(r, (l) => l.doNo)}</td>
                  <td className={c}>
                    {stack(r, (l) =>
                      l.failed ? (
                        <span title={`Failed: ${l.failed}\n${l.location}`}>
                          <b className="text-rose-600">FAILED ({l.failed})</b> {l.location}
                        </span>
                      ) : (
                        <span title={l.location}>{l.location}</span>
                      ),
                    )}
                  </td>
                  <td className={c} />
                  {shared(r?.out)}
                  {shared(r?.back)}
                  {shared(r?.km)}
                  <td className={c} />
                  <td className={`${c} text-center`}>{stack(r, (l) => (l.cement ? l.cement : ""))}</td>
                </tr>
              ))}
              <tr className="h-[17px]">{Array.from({ length: 10 }, (_, k) => <td key={k} className={c} />)}</tr>

              <tr>
                <td className={c} /><td className={c} />
                <th className={h}>DAILY CHECKING LORRY REPORT</th>
                <td colSpan={7} className={c} />
              </tr>
              {PENGERANG_CHECKS.map((x, i) => {
                // Tyres (6 front, 7 back) sit on the right of the same five rows, as on the paper form.
                const tyre = i === 0 ? PENGERANG_TYRES[0] : i === 2 ? PENGERANG_TYRES[1] : null;
                const side = [PENGERANG_TYRES[0].sides[0], ...PENGERANG_TYRES[1].sides][i];
                return (
                  <tr key={i}>
                    <td className={c} />
                    <td className={`${c} text-right font-bold`}>{x.no}</td>
                    <th className={h}>{x.item}</th>
                    <th className={h}>{x.scale}</th>
                    <td className={`${c} text-right font-bold`}>{tyre?.no}</td>
                    <th colSpan={2} className={h}>{tyre?.item}</th>
                    <th className={h}>{side}</th>
                    <td className={c} /><td className={c} />
                  </tr>
                );
              })}
              <tr className="h-[17px]"><td colSpan={10} className={c} /></tr>
              {[
                ["CHECKING BY:", "TOTAL CEMENT QTY (OUT) :", totalCement || ""],
                ["VERIFIED BY:", "GRN CEMENT QTY:", ""],
                ["CONFIRMED BY:", "BALANCE CEMENT QTY:", ""],
              ].map(([a, b, v]) => (
                <tr key={a}>
                  <td colSpan={2} className={c} />
                  <th className={label}>{a}</th>
                  <td className={c} />
                  <th colSpan={3} className={label}>{b}</th>
                  <td colSpan={3} className={`${c} font-semibold`}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
