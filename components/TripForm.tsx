"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Workbook, Worksheet } from "exceljs";
import { recordTripFormDo, saveTripNote, setAttemptPoints, undoTripFormDo } from "@/app/actions";
import { LORRY_CHECKS as CHECKS, NOTE_MAX, checkField } from "@/lib/trip-form";

// Printed at the top of the monthly trip form.
const COMPANY_ZH = "高福五金建築材料 (馬) 有限公司";
const COMPANY_EN = "KOW HOCK BUILDING MATERIALS (M) SDN BHD (733832-T)";
const ROWS = 31; // monthly form rows
const BOXES = 12; // DO boxes on one daily form page (2 columns × 6)
const SIGNATURES = ["PREPARED BY", "BRANCH MANAGER", "CONFIRM BY", "APPROVED BY"];

export type TripDo = { id: string; doNo: string; location: string; timeIn: string; timeBack: string; points: number | null; manual: boolean;
  /** Its branch has points off (Admin access) and it earns nothing: the points box stays blank. */
  noPoints?: boolean;
  /** AutoCount address, set only when the office changed the delivery address used for points (`location` is the new one). */
  original: string;
  /** Why this attempt failed; set only on failed attempts (they earn the DO's points unless others are keyed in). */
  failed?: string;
  /** Failed attempt: the points staff keyed in for it (e.g. 0); null = it earns the DO's points. */
  attemptPoints?: number | null;
  /** Recorded on this form (Save), so it can be undone here. */
  fromTripForm?: boolean;
  /** Given for this day but not delivered: red, no points until the office fills in its times and saves. */
  notDone?: boolean };
/** Every day with DOs has points off, and none earned: the monthly TOTAL stays blank too. */
const allNoPoints = (days: TripDay[]) => days.some((d) => d.noPoints) && days.every((d) => d.noPoints || d.points === 0);

/** noPoints: no DO that day earned points because their branch has points off; Point and Amount stay blank. */
export type TripDay = { date: string; points: number; noPoints?: boolean; rm: number; trips: number; lorry: string; missingPoints: number; notDone: number; dos: TripDo[] };

/** canEditPoints: may type points for a DO added on the form (lib/access.ts); without it the box stays blank. */
/** savedNotes: what the office typed and saved so far, by date then box (trip_form_notes, lib/trip-form.ts). */
type Props = { driver: string; driverId: string; branch: string; lorry: string; from: string; to: string; days: TripDay[]; canEditPoints: boolean; savedNotes: Record<string, Record<string, string>> };
type Remarks = Record<string, string>;
type SetText = (f: (r: Record<string, string>) => Record<string, string>) => void;
/** Monthly Remarks by date: what's in each box, and what's saved. */
type RemarkState = { remarks: Remarks; setRemarks: SetText; saved: Remarks; setSaved: SetText };
/**
 * What the office typed into the daily form's blank boxes, by box key. Lorry checks and Trip save
 * themselves (`daySaved`, keys = lib/trip-form.ts fields); typed DO boxes save with their Save button.
 */
type Filled = { filled: Record<string, string>; setFilled: SetText };
type DaySaved = { daySaved: Record<string, string>; setDaySaved: SetText };

/** 2026-06-29 → 29.06.2026 (or 29/06/2026 with sep "/"). */
const dotted = (iso: string, sep = ".") => iso.split("-").reverse().join(sep);
const slashed = (iso: string) => dotted(iso, "/");
const rm = (n: number) => `RM${n.toFixed(2)}`;

/**
 * Splits DOs into pages of 12; on a page the left column fills first, like the paper form.
 * `spare`: when the last page is full, one more blank page so another DO can still be typed in.
 */
function pages(dos: TripDo[], spare = false): (TripDo | undefined)[][][] {
  const out: (TripDo | undefined)[][][] = [];
  const n = spare && dos.length && dos.length % BOXES === 0 ? dos.length + 1 : Math.max(dos.length, 1);
  for (let i = 0; i < n; i += BOXES) {
    const page = dos.slice(i, i + BOXES);
    out.push(Array.from({ length: BOXES / 2 }, (_, r) => [page[r], page[r + BOXES / 2]]));
  }
  return out;
}

export function TripForm(props: Props) {
  const daily = props.from === props.to;
  // Monthly: each day's saved Remark. Daily: that day's saved lorry checks / trips.
  const initialRemarks = () => Object.fromEntries(Object.entries(props.savedNotes).flatMap(([d, n]) => (n.remark ? [[d, n.remark]] : [])));
  const [remarks, setRemarks] = useState<Remarks>(initialRemarks);
  const [saved, setSaved] = useState<Remarks>(initialRemarks);
  const [filled, setFilled] = useState<Record<string, string>>(() => ({ ...props.savedNotes[props.from] }));
  const [daySaved, setDaySaved] = useState<Record<string, string>>(() => ({ ...props.savedNotes[props.from] }));
  const unsaved = daily
    ? DAY_FIELDS.filter((k) => (filled[k] ?? "").trim() !== (daySaved[k] ?? "")).length
    : props.days.filter((x) => (remarks[x.date] ?? "").trim() !== (saved[x.date] ?? "")).length;
  // Boxes save when you leave them; warn before closing the tab with one still unsaved.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const [busy, setBusy] = useState(false);
  const day = props.days[0];
  const missing = props.days.reduce((s, x) => s + x.missingPoints, 0);
  const notDone = props.days.reduce((s, x) => s + x.notDone, 0);

  async function exportExcel() {
    setBusy(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      if (daily) dailySheet(wb, props, filled);
      else monthlySheet(wb, props, remarks);
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `${daily ? "Daily" : "Monthly"} Trip Form - ${props.driver} - ${daily ? props.from : `${props.from} to ${props.to}`}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="mr-auto text-sm font-medium text-amber-700">
          {unsaved > 0 && `${unsaved} box${unsaved > 1 ? "es" : ""} not saved yet`}
        </span>
        <button type="button" onClick={() => window.print()} className="btn-secondary">
          PDF / Print
        </button>
        <button type="button" disabled={busy} onClick={exportExcel} className="btn-primary">
          {busy ? "Exporting…" : "Excel"}
        </button>
      </div>
      {missing > 0 && (
        <p className="text-sm text-amber-700 print:hidden">
          {missing} delivered DO{missing > 1 ? "s have" : " has"} no points yet — key them in on Driver status, or the totals are short.
        </p>
      )}

      {notDone > 0 && (
        <p className="text-sm font-medium text-rose-700 print:hidden">
          {notDone} DO{notDone > 1 ? "s" : ""} given for {daily ? "this day" : "these days"} {notDone > 1 ? "aren't" : "isn't"} delivered (red) and earn no points.
          {daily ? " Fill in time in and time back, then press SAVE." : " Open that day to fill in the times."}
        </p>
      )}

      {daily ? (
        pages(day.dos, true).map((rows, i, all) => <DailyPage key={i} {...props} day={day} rows={rows} page={i} spare={i > 0 && i === all.length - 1 && rows.every((pair) => pair.every((x) => !x))} filled={filled} setFilled={setFilled} daySaved={daySaved} setDaySaved={setDaySaved} />)
      ) : (
        <MonthlyPage {...props} remarks={remarks} setRemarks={setRemarks} saved={saved} setSaved={setSaved} />
      )}
    </div>
  );
}

// ---------- On screen / print (PDF) ----------------------------------

const cell = "border border-black px-1.5 py-1";
const baseCell = cell;
const head = `${cell} text-left font-bold uppercase`;
/** Typed-in text is italic, so it stands apart from what the app filled in. */
const typedText = "italic";

/** Box keys: lorry checks are one set for the day; DO boxes are per page/row/side/field. */
const checkKey = checkField;
/** Daily boxes that save themselves (trip_form_notes). */
const DAY_FIELDS = ["trips", ...CHECKS.map(checkKey)];
const boxKey = (page: number, row: number, side: number, field: string) => `do:${page}:${row}:${side}:${field}`;

/** A blank box the office can type into; prints and exports what was typed. */
function Blank({ k, label, filled, setFilled, className = "" }: Filled & { k: string; label: string; className?: string }) {
  return (
    <input
      value={filled[k] ?? ""}
      onChange={(e) => setFilled((r) => ({ ...r, [k]: e.target.value.toUpperCase() }))}
      className={`w-full bg-transparent outline-none focus:bg-brand-50 print:focus:bg-transparent ${typedText} ${className}`}
      aria-label={label}
    />
  );
}

/** `spare`: the extra blank page added after a full one, for typing in more DOs (not printed). */
function DailyPage({ branch, driver, driverId, lorry, day, rows, page, spare, filled, setFilled, daySaved, setDaySaved, canEditPoints }: Props & Filled & DaySaved & { day: TripDay; rows: (TripDo | undefined)[][]; page: number; spare?: boolean }) {
  // A daily box that saves itself (lorry checks, Trip).
  const note = (k: string, label: string) => (
    <NoteBox
      driverId={driverId}
      date={day.date}
      field={k}
      label={label}
      value={filled[k] ?? ""}
      set={(f) => setFilled((r) => ({ ...r, [k]: f(r[k] ?? "") }))}
      saved={daySaved[k] ?? ""}
      onSaved={(v) => setDaySaved((r) => ({ ...r, [k]: v }))}
      className="h-full"
    />
  );
  return (
    // Printed: a fixed A4-sized block (190×270mm inside the 10mm margins) with the form centred in it.
    <div className={`${spare ? "print:hidden " : ""}trip-page mx-auto w-full max-w-[190mm] bg-white p-3 text-[13px] text-black shadow sm:p-4 sm:text-[11px] print:flex print:h-[270mm] print:w-[190mm] print:max-w-none print:flex-col print:justify-center print:p-0 print:text-[12px] print:shadow-none`}>
      {spare && <p className="mb-2 text-xs text-slate-500">Extra page: the one before is full. Type more DOs here.</p>}
      {/* Phones: title + branch above the lorry checks instead of squeezed beside them. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4 print:flex-row print:gap-4">
        <div className="w-full space-y-2 sm:w-[38%] sm:space-y-4 print:w-[38%] print:space-y-4">
          <h2 className="text-base font-bold underline">DELIVERY TRIP TRACKING</h2>
          <div className="border-2 border-black px-3 py-3 text-sm font-bold uppercase">Branch&nbsp;&nbsp;{branch}</div>
        </div>
        <table className="flex-1 border-collapse">
          <tbody>
            <tr>
              <th rowSpan={2} className={`${head} w-[22%] text-center`}>Lorry checking</th>
              {CHECKS.map((c) => (
                <th key={c} className={`${head} text-center text-[9px]`}>{c}</th>
              ))}
            </tr>
            <tr>
              {CHECKS.map((c) => (
                <td key={c} className={`${cell} h-6 py-0`}>
                  {note(checkKey(c), c)}
                </td>
              ))}
            </tr>
            <tr>
              <th rowSpan={2} className={`${head} text-center text-[9px]`}>Daily trip calculation</th>
              <th className={`${head} text-center`}>Trip</th>
              <th className={`${head} text-center`}>Point</th>
              <th colSpan={2} className={`${head} text-center`}>Amount</th>
            </tr>
            <tr>
              <td className={`${cell} h-6 py-0 text-center`}>
                {day.trips || note("trips", "Trips")}
              </td>
              <td className={`${cell} text-center font-semibold`}>{day.noPoints ? "" : day.points}</td>
              <td colSpan={2} className={`${cell} text-center`}>{day.noPoints ? "" : rm(day.rm)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Phones: Date / Driver / Lorry one per row. Screen-only; print uses the table below. */}
      <table className="mt-4 w-full border-collapse sm:hidden print:hidden">
        <tbody>
          <tr><th className={`${head} w-[35%]`}>Date</th><td className={cell}>{dotted(day.date)}</td></tr>
          <tr><th className={head}>Driver</th><td className={cell}>{driver}</td></tr>
          <tr><th className={head}>Lorry no</th><td className={cell}>{day.lorry || lorry}</td></tr>
        </tbody>
      </table>
      <table className="mt-4 hidden w-full border-collapse sm:table print:table">
        <tbody>
          <tr>
            <th className={`${head} w-[10%]`}>Date</th>
            <td className={`${cell} w-[14%]`}>{dotted(day.date)}</td>
            <th className={`${head} w-[10%]`}>Driver</th>
            <td className={cell}>{driver}</td>
            <th className={`${head} w-[12%]`}>Lorry no</th>
            <td className={`${cell} w-[18%]`}>{day.lorry || lorry}</td>
          </tr>
        </tbody>
      </table>

      {/*
        Phones: one DO box per row (1–6 then 7–12, the same order as the two columns below), so boxes aren't squeezed.
        Same boxes and keys as the A4 table, so typing in either fills both; only one is ever shown.
      */}
      <table className="mt-4 w-full table-fixed border-collapse sm:hidden print:hidden">
        <colgroup>
          <col className="w-[28%]" /><col className="w-[52%]" /><col className="w-[20%]" />
        </colgroup>
        {[0, 1].flatMap((side) =>
          rows.map((pair, r) => (
            <tbody key={`${side}:${r}`}>
              {FIELDS.map((f, k) => (
                <tr key={f}>
                  <DoBoxRow field={f} row={k} x={pair[side]} at={(field) => boxKey(page, r, side, field)} filled={filled} setFilled={setFilled} driverId={driverId} date={day.date} canPoints={canEditPoints} />
                </tr>
              ))}
            </tbody>
          ))
        )}
      </table>
      <table className="mt-4 hidden w-full table-fixed border-collapse sm:table print:table">
        <colgroup>
          <col className="w-[15%]" /><col className="w-[25%]" /><col className="w-[10%]" />
          <col className="w-[15%]" /><col className="w-[25%]" /><col className="w-[10%]" />
        </colgroup>
        {rows.map((pair, r) => (
          <tbody key={r}>
            {FIELDS.map((f, k) => (
              <tr key={f}>
                {pair.map((x, side) => (
                  <DoBoxRow key={side} field={f} row={k} x={x} at={(field) => boxKey(page, r, side, field)} filled={filled} setFilled={setFilled} driverId={driverId} date={day.date} canPoints={canEditPoints} />
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

const LABELS = { doNo: "DO NO.", location: "LOCATION", timeIn: "TIME IN", timeBack: "TIME BACK" } as const;
type Field = keyof typeof LABELS;
const FIELDS = Object.keys(LABELS) as Field[];

function DoBoxRow({ field, row, x, at, filled, setFilled, driverId, date, canPoints }: Filled & { field: Field; row: number; x?: TripDo; at: (field: string) => string; driverId: string; date: string; canPoints: boolean }) {
  const value = x?.[field] ?? "";
  // Not delivered yet: the whole box is red until the office fills in its times and saves it.
  const cell = x?.notDone ? `${baseCell} bg-rose-100` : baseCell;
  const head = `${cell} text-left font-bold uppercase`;
  const blank = (f: string, className?: string) => <Blank k={at(f)} label={f === "points" ? "Points" : LABELS[field]} filled={filled} setFilled={setFilled} className={className} />;
  return (
    <>
      <th className={`${head} h-8 text-[10px] print:h-[8.5mm] print:text-[11px]`}>{LABELS[field]}</th>
      {field === "location" && x?.failed ? (
        // Failed attempt: why, above the address (its points count unless marked No points).
        <td className={`${cell} py-0.5 leading-tight`} title={`Failed: ${x.failed}\n${value}`}>
          <div className="truncate text-[9px] font-semibold text-rose-600 print:text-[10px]">❌ Failed: {x.failed}</div>
          <div className="line-clamp-2 break-words">{value}</div>
        </td>
      ) : field === "location" && x?.original ? (
        // Address changed by the office: the AutoCount one on top, the one used for points below.
        <td className={`${cell} py-0.5 leading-tight`} title={`Original: ${x.original}\nUpdated: ${value}`}>
          <div className="truncate text-[9px] text-slate-500 print:text-[10px]">{x.original}</div>
          <div className="line-clamp-2 break-words">{value}</div>
        </td>
      ) : field === "location" && !value ? (
        <td className={`${cell} py-0`}>{blank(field)}</td>
      ) : field === "location" ? (
        // Long addresses wrap onto a second line (cut off after that) instead of being cut at one.
        <td className={`${cell} py-0.5 leading-tight`} title={value}>
          <div className="line-clamp-2 break-words">{value}</div>
        </td>
      ) : value ? (
        <td className={`${cell} truncate ${row === 0 ? "font-semibold" : ""}`} title={value}>{value}</td>
      ) : (
        <td className={`${cell} py-0 ${row === 0 ? "font-semibold" : ""}`}>{blank(field)}</td>
      )}
      {row === 0 ? (
        x?.notDone ? (
          <th className={`${head} p-0 text-center text-[10px]`}>
            <SaveBox at={at} filled={filled} setFilled={setFilled} driverId={driverId} date={date} doNo={x.doNo} />
            <span className="hidden text-rose-700 print:inline">NOT DONE</span>
          </th>
        ) : x?.failed ? (
          <th className={`${head} p-0 text-center text-[10px] text-rose-600`} title={`Failed: ${x.failed}`}>
            {canPoints ? <AttemptPointsBox x={x} /> : null}
            <span className={canPoints ? "hidden print:inline" : ""}>FAILED</span>
          </th>
        ) : x?.fromTripForm ? (
          <th className={`${head} p-0 text-center text-[10px]`}>
            <UndoBox x={x} />
            <span className="hidden print:inline">Remark</span>
          </th>
        ) : !x && filled[at("doNo")]?.trim() ? (
          <th className={`${head} p-0 text-center text-[10px]`}>
            <SaveBox at={at} filled={filled} setFilled={setFilled} driverId={driverId} date={date} />
            <span className="hidden print:inline">Remark</span>
          </th>
        ) : (
          <th className={`${head} text-center text-[10px]`}>Remark</th>
        )
      ) : row === 1 ? (
        <td
          rowSpan={3}
          className={`${cell} text-center text-xl font-semibold ${x?.manual ? "bg-blue-100 print:bg-blue-100" : ""}`}
          title={x?.attemptPoints != null ? "Points keyed in by staff for this failed attempt" : x?.manual ? "Points keyed in by staff" : undefined}
        >
          {/* A real DO's points come from Driver status; typed ones reach the totals once the box is saved. */}
          {x && !x.notDone ? (x.noPoints ? "" : x.points ?? "") : canPoints ? blank("points", "text-center") : ""}
        </td>
      ) : null}
    </>
  );
}

/**
 * Saves a typed-in DO box to that DO (one already in the system): delivered by this driver on
 * this day, with the typed times and points, so it joins the totals. The box then fills from the DO.
 */
/** `doNo`: a DO already on the form (given for this day, not delivered); else the typed DO number. */
function SaveBox({ at, filled, setFilled, driverId, date, doNo }: Filled & { at: (field: string) => string; driverId: string; date: string; doNo?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const keys = ["doNo", "location", "timeIn", "timeBack", "points"].map(at);
  return (
    <button
      type="button"
      disabled={pending}
      title="Save this DO to the driver's trip: marks it delivered on this day, with these times and points"
      className="h-full w-full bg-brand-600 py-1 font-bold text-white hover:bg-brand-700 disabled:opacity-60 print:hidden"
      onClick={() =>
        start(async () => {
          try {
            await recordTripFormDo({
              driverId,
              date,
              doNo: doNo ?? filled[at("doNo")] ?? "",
              timeIn: filled[at("timeIn")] ?? "",
              timeBack: filled[at("timeBack")] ?? "",
              points: filled[at("points")] ?? "",
            });
            setFilled((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
            router.refresh();
          } catch (e) {
            alert(e instanceof Error ? e.message : "Could not save");
          }
        })
      }
    >
      {pending ? "…" : "SAVE"}
    </button>
  );
}

/**
 * On a failed attempt (staff who may edit points): key in what this attempt earns — e.g. 0 so only the
 * redelivery counts, or leave it blank to go back to the DO's own points. `x.id` is the attempt's id.
 */
function AttemptPointsBox({ x }: { x: TripDo }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const keyed = x.attemptPoints != null;
  return (
    <button
      type="button"
      disabled={pending}
      title={`Failed: ${x.failed} · click to set the points this failed attempt earns`}
      className={`h-full w-full py-1 font-bold disabled:opacity-60 print:hidden ${keyed ? "bg-blue-100 text-rose-700 hover:bg-blue-200" : "bg-rose-50 text-rose-700 hover:bg-rose-100"}`}
      onClick={() => {
        const typed = prompt(
          `Points for this failed attempt of ${x.doNo} (e.g. 0 = no points; the redelivery still earns its own).\nLeave empty to use the DO's own points.`,
          keyed ? String(x.attemptPoints) : "",
        );
        if (typed === null) return; // Cancel
        start(async () => {
          try {
            await setAttemptPoints(x.id, typed);
            router.refresh();
          } catch (e) {
            alert(e instanceof Error ? e.message : "Could not save");
          }
        });
      }}
    >
      {pending ? "…" : "FAILED · SET PTS"}
    </button>
  );
}

/** Undoes a box saved from this form: the DO goes back to Unassigned. */
function UndoBox({ x }: { x: TripDo }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      title="Typed in on the trip form · undo: back to Unassigned, not delivered"
      className="h-full w-full bg-slate-200 py-1 font-bold text-slate-700 hover:bg-rose-100 hover:text-rose-700 disabled:opacity-60 print:hidden"
      onClick={() => {
        if (!confirm(`Undo ${x.doNo}? It goes back to Unassigned and comes off this trip form.`)) return;
        start(async () => {
          try {
            await undoTripFormDo(x.id);
            router.refresh();
          } catch (e) {
            alert(e instanceof Error ? e.message : "Could not undo");
          }
        });
      }}
    >
      {pending ? "…" : "UNDO"}
    </button>
  );
}

function MonthlyPage({
  branch, driver, lorry, from, to, days, driverId, remarks, setRemarks, saved, setSaved,
}: Props & RemarkState) {
  const rows = Array.from({ length: ROWS }, (_, i) => days[i]);
  // Tighter rows than the daily form so all 31 days + signatures fit on one A4 page.
  const cell = "border border-black px-1.5 py-0.5 leading-tight";
  return (
    <div className="trip-page mx-auto w-full max-w-[190mm] bg-white p-3 text-[12px] text-black shadow sm:p-6 print:max-w-none print:p-0 print:shadow-none">
      <div className="flex items-center gap-3">
        <img src="/kowhock-logo-full.png" alt="Kow Hock" width={500} height={387} className="h-10 w-auto shrink-0 sm:h-16 print:h-16" />
        <div>
          <p className="text-base font-bold">{COMPANY_ZH}</p>
          <p className="font-bold">{COMPANY_EN}</p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr_auto_1fr] print:grid-cols-[auto_1fr_auto_1fr]">
        <span>DATE</span>
        <span className="border-b border-black">: {dotted(from)}&nbsp;&nbsp;<b>TO</b>&nbsp;&nbsp;{dotted(to)}</span>
        <span>DRIVER</span>
        <span className="border-b border-black uppercase">: {driver}</span>
        <span>BRANCH</span>
        <span className="border-b border-black uppercase">: {branch}</span>
        <span>LORRY</span>
        <span className="border-b border-black">: {lorry}</span>
      </div>

      <table className="mt-3 w-full border-collapse border-2 border-black">
        <thead>
          <tr className="bg-slate-300 print:bg-slate-300">
            <th className={`${cell} w-[8%]`}>NO.</th>
            <th className={`${cell} w-[20%]`}>DATE</th>
            <th className={`${cell} w-[18%]`}>TOTAL POINTS</th>
            <th className={`${cell} w-[18%]`}>AMOUNT</th>
            <th className={cell}>REMARKS</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x, i) => (
            <tr key={i} className={x && x.points === 0 && !x.noPoints ? "bg-slate-200 print:bg-slate-200" : ""}>
              <td className={`${cell} text-center`}>{i + 1}</td>
              <td className={`${cell} text-center`}>
                {x ? (
                  <Link href={`?driver=${driverId}&from=${x.date}&to=${x.date}`} className="hover:underline print:no-underline" title="Open this day's daily trip form">
                    {slashed(x.date)}
                  </Link>
                ) : (
                  "-"
                )}
              </td>
              <td className={`${cell} text-center`}>{x?.noPoints ? "" : x?.points ?? 0}</td>
              <td className={`${cell} text-center`}>{x?.noPoints ? "" : rm(x?.rm ?? 0)}</td>
              <td className={`${cell} py-0 text-center`}>
                {x && (
                  <NoteBox
                    driverId={driverId}
                    date={x.date}
                    field="remark"
                    label={`Remark for ${slashed(x.date)}`}
                    value={remarks[x.date] ?? ""}
                    set={(f) => setRemarks((r) => ({ ...r, [x.date]: f(r[x.date] ?? "") }))}
                    saved={saved[x.date] ?? ""}
                    onSaved={(v) => setSaved((r) => ({ ...r, [x.date]: v }))}
                    className="py-0.5 leading-tight"
                  />
                )}
              </td>
            </tr>
          ))}
          <tr className="font-bold">
            <td colSpan={2} className={`${cell} text-center`}>TOTAL</td>
            <td className={`${cell} text-center`}>{allNoPoints(days) ? "" : days.reduce((s, x) => s + x.points, 0)}</td>
            <td className={`${cell} text-center`}>{allNoPoints(days) ? "" : rm(days.reduce((s, x) => s + x.rm, 0))}</td>
            <td className="border-l border-black" />
          </tr>
        </tbody>
      </table>

      <div className="mt-[74px] grid grid-cols-2 gap-x-6 gap-y-10 text-center sm:grid-cols-4 sm:gap-6 print:grid-cols-4 print:gap-6">
        {SIGNATURES.map((s) => (
          <span key={s} className="border-t border-black pt-1">{s}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * A trip form box that saves itself when you leave it (or press Enter): monthly Remarks, daily
 * Lorry checking and Trip (saveTripNote). Amber = not saved yet, red = the save failed (hover for why).
 */
function NoteBox({ driverId, date, field, label, value, set, saved, onSaved, className = "" }: {
  driverId: string; date: string; field: string; label: string;
  value: string; set: (f: (v: string) => string) => void; saved: string; onSaved: (v: string) => void; className?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const dirty = value.trim() !== saved;
  const save = () => {
    if (!dirty || pending) return;
    setError(null);
    start(async () => {
      try {
        const done = await saveTripNote({ driverId, date, field, value });
        onSaved(done);
        set((v) => (v === value ? done : v)); // tidy the box only if nothing was typed while saving
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save");
      }
    });
  };
  return (
    <input
      value={value}
      maxLength={NOTE_MAX}
      onChange={(e) => {
        setError(null);
        const v = e.target.value.toUpperCase();
        set(() => v);
      }}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      title={error ? `Not saved: ${error}` : pending ? "Saving…" : dirty ? "Not saved yet — leave the box to save" : undefined}
      className={`w-full text-center outline-none focus:bg-brand-50 print:bg-transparent print:focus:bg-transparent ${typedText} ${
        error ? "bg-rose-100" : dirty || pending ? "bg-amber-50" : "bg-transparent"
      } ${className}`}
      aria-label={label}
      aria-invalid={!!error}
    />
  );
}

// ---------- Excel (same layouts) -------------------------------------

const thin = { style: "thin" as const };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const grey = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFD9D9D9" } };
const typedFont = { italic: true }; // typed in by the office
const lightBlue = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFDBEAFE" } }; // points keyed in by staff

/** Writes a value with a border; `merge` = "B3:C3" style range starting at `at`. */
function put(ws: Worksheet, at: string, value: string | number | null, opts: { bold?: boolean; merge?: string; center?: boolean; fill?: boolean; noBorder?: boolean; size?: number; typed?: boolean } = {}) {
  if (opts.merge) ws.mergeCells(opts.merge);
  const c = ws.getCell(at);
  c.value = value;
  c.font = { bold: opts.bold, size: opts.size ?? 10, ...(opts.typed ? typedFont : {}) };
  c.alignment = { vertical: "middle", horizontal: opts.center ? "center" : "left", wrapText: true };
  if (opts.fill) c.fill = grey;
  if (!opts.noBorder) {
    const cells = opts.merge ? opts.merge.split(":") : [at];
    const [c1, r1] = [cells[0].replace(/\d+/g, ""), Number(cells[0].replace(/\D+/g, ""))];
    const [c2, r2] = [cells[cells.length - 1].replace(/\d+/g, ""), Number(cells[cells.length - 1].replace(/\D+/g, ""))];
    for (let r = r1; r <= r2; r++)
      for (let col = c1.charCodeAt(0); col <= c2.charCodeAt(0); col++) {
        const x = ws.getCell(`${String.fromCharCode(col)}${r}`);
        x.border = border;
        if (opts.fill) x.fill = grey;
      }
  }
}

function setupPage(ws: Worksheet, onePage = false) {
  ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: onePage ? 1 : 0, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } };
}

function dailySheet(wb: Workbook, p: Props, filled: Record<string, string>) {
  const day = p.days[0];
  pages(day.dos).forEach((rows, n) => {
    const ws = wb.addWorksheet(n ? `Daily (${n + 1})` : "Daily");
    setupPage(ws);
    ws.columns = [14, 24, 10, 14, 24, 10].map((width) => ({ width }));

    put(ws, "A1", "DELIVERY TRIP TRACKING", { bold: true, merge: "A1:B1", noBorder: true, size: 13 });
    ws.getCell("A1").font = { bold: true, underline: true, size: 13 };
    put(ws, "A3", `BRANCH   ${p.branch.toUpperCase()}`, { bold: true, merge: "A3:B5", size: 12 });

    // Right-hand blocks over columns C–F: lorry checks (ticked by hand), then the day's totals.
    put(ws, "C1", "LORRY CHECKING", { bold: true, merge: "C1:F1", center: true });
    CHECKS.forEach((c, i) => {
      put(ws, `${"CDEF"[i]}2`, c, { bold: true, center: true });
      put(ws, `${"CDEF"[i]}3`, filled[checkKey(c)] ?? "", { center: true, typed: true });
    });
    put(ws, "C4", "DAILY TRIP CALCULATION", { bold: true, merge: "C4:F4", center: true });
    put(ws, "C5", "TRIP", { bold: true, center: true });
    put(ws, "D5", "POINT", { bold: true, center: true });
    put(ws, "E5", "AMOUNT", { bold: true, merge: "E5:F5", center: true });
    put(ws, "C6", day.trips || (filled.trips ?? ""), { center: true, typed: !day.trips });
    put(ws, "D6", day.noPoints ? "" : day.points, { center: true, bold: true });
    put(ws, "E6", day.noPoints ? "" : rm(day.rm), { merge: "E6:F6", center: true });

    put(ws, "A8", "DATE", { bold: true });
    put(ws, "B8", dotted(day.date));
    put(ws, "C8", "DRIVER", { bold: true });
    put(ws, "D8", p.driver, { merge: "D8:F8" });
    put(ws, "A9", "LORRY NO", { bold: true });
    put(ws, "B9", day.lorry || p.lorry);

    let r = 11;
    for (const [row, pair] of rows.entries()) {
      const last = r + FIELDS.length - 1;
      pair.forEach((x, side) => {
        const [L, V, R] = side ? ["D", "E", "F"] : ["A", "B", "C"];
        FIELDS.forEach((f, k) => {
          put(ws, `${L}${r + k}`, LABELS[f], { bold: true });
          const typed = filled[boxKey(n, row, side, f)] ?? "";
          const auto =
            f === "location" && x?.failed ? `FAILED: ${x.failed}\n${x.location}`
            : f === "location" && x?.original ? `Original: ${x.original}\nUpdated: ${x.location}`
            : x?.[f];
          put(ws, `${V}${r + k}`, auto || typed, { bold: k === 0, typed: !auto });
        });
        put(ws, `${R}${r}`, x?.failed ? "FAILED" : x?.notDone ? "NOT DONE" : "REMARK", { bold: true, center: true });
        const real = x && !x.notDone;
        put(ws, `${R}${r + 1}`, real ? (x.noPoints ? "" : x.points ?? "") : filled[boxKey(n, row, side, "points")] ?? "", { merge: `${R}${r + 1}:${R}${last}`, center: true, bold: true, size: 14, typed: !real });
        if (x?.manual) for (let k = r + 1; k <= last; k++) ws.getCell(`${R}${k}`).fill = lightBlue;
      });
      // The location line fits two lines of text, or four when it shows the original and updated address.
      const changed = pair.some((x) => x?.original || x?.failed);
      FIELDS.forEach((f, k) => (ws.getRow(r + k).height = f === "location" ? (changed ? 52 : 28) : 20));
      r += FIELDS.length;
    }
  });
}

function monthlySheet(wb: Workbook, p: Props, remarks: Record<string, string>) {
  const ws = wb.addWorksheet("Monthly");
  setupPage(ws, true);
  ws.columns = [7, 16, 16, 16, 34].map((width) => ({ width }));

  put(ws, "A1", COMPANY_ZH, { bold: true, merge: "A1:E1", noBorder: true, size: 14 });
  put(ws, "A2", COMPANY_EN, { bold: true, merge: "A2:E2", noBorder: true, size: 11 });
  put(ws, "A4", "DATE", { merge: "A4:B4", noBorder: true });
  put(ws, "C4", `: ${dotted(p.from)}  TO  ${dotted(p.to)}`, { merge: "C4:D4", noBorder: true });
  put(ws, "E4", `DRIVER : ${p.driver.toUpperCase()}`, { noBorder: true });
  put(ws, "A5", "BRANCH", { merge: "A5:B5", noBorder: true });
  put(ws, "C5", `: ${p.branch.toUpperCase()}`, { merge: "C5:D5", noBorder: true });
  put(ws, "E5", `LORRY : ${p.lorry}`, { noBorder: true });

  ["NO.", "DATE", "TOTAL POINTS", "AMOUNT", "REMARKS"].forEach((h, i) => put(ws, `${"ABCDE"[i]}7`, h, { bold: true, center: true, fill: true }));
  for (let i = 0; i < ROWS; i++) {
    const x = p.days[i];
    const r = 8 + i;
    const shade = !!x && x.points === 0 && !x.noPoints; // grey = no points that day (points off isn't shaded)
    put(ws, `A${r}`, i + 1, { center: true, fill: shade });
    put(ws, `B${r}`, x ? slashed(x.date) : "-", { center: true, fill: shade });
    put(ws, `C${r}`, x?.noPoints ? "" : x?.points ?? 0, { center: true, fill: shade });
    put(ws, `D${r}`, x?.noPoints ? "" : x?.rm ?? 0, { center: true, fill: shade });
    put(ws, `E${r}`, x ? remarks[x.date] ?? "" : "", { center: true, fill: shade, typed: true });
    ws.getCell(`D${r}`).numFmt = '"RM"#,##0.00';
    ws.getRow(r).height = 16;
  }
  const t = 8 + ROWS;
  put(ws, `A${t}`, "TOTAL", { bold: true, merge: `A${t}:B${t}`, center: true });
  put(ws, `C${t}`, allNoPoints(p.days) ? "" : p.days.reduce((s, x) => s + x.points, 0), { bold: true, center: true });
  put(ws, `D${t}`, allNoPoints(p.days) ? "" : p.days.reduce((s, x) => s + x.rm, 0), { bold: true, center: true });
  ws.getCell(`D${t}`).numFmt = '"RM"#,##0.00';

  const s = t + 5;
  // PREPARED BY | BRANCH MANAGER | CONFIRM BY | APPROVED BY, each over a signature line.
  [["A", "B"], ["C", "C"], ["D", "D"], ["E", "E"]].forEach(([a, b], i) => {
    put(ws, `${a}${s}`, SIGNATURES[i], { merge: a === b ? undefined : `${a}${s}:${b}${s}`, center: true, noBorder: true });
    ws.getCell(`${a}${s}`).border = { top: thin };
    if (a !== b) ws.getCell(`${b}${s}`).border = { top: thin };
  });
}
