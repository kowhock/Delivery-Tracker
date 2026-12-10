import { canPlan } from "./branches";

/**
 * The office's remarks on a DO ("+ Add remarks" on the Deliveries card), one per line. Began as typed
 * items for M- DOs, before AutoCount sent invoice items; now on every DO. Free text, no number checks.
 * Saved in delivery_orders.item_note, which the AutoCount sync never writes.
 */
export const ITEM_NOTE_MAX = 1000;
export const ITEM_NOTE_MAX_LINES = 40;

/** Inter-company invoice delivered as a DO. */
export const isIcbDo = (doNo: string | null | undefined) => !!doNo && doNo.trim().toUpperCase().startsWith("M-");

/** As typed, tidied: each line trimmed (inner spaces collapsed), blank lines dropped. null if nothing is left. */
export function cleanItemNote(text: string | null | undefined): string | null {
  const lines = (text ?? "")
    .split(/\r\n|\r|\n/)
    .map((l) => l.replace(/[\s ]+/g, " ").trim())
    .filter(Boolean);
  if (!lines.length) return null;
  if (lines.length > ITEM_NOTE_MAX_LINES) throw new Error(`At most ${ITEM_NOTE_MAX_LINES} remark lines.`);
  const note = lines.join("\n");
  if (note.length > ITEM_NOTE_MAX) throw new Error(`Remarks can be at most ${ITEM_NOTE_MAX} characters.`);
  return note;
}

/**
 * The history line for a remarks change (status_events.note, shown on the Work history page), with the
 * text itself so admins can see what was written: "M-DO-1 remarks: 2 bags short / call first (was: …)".
 */
export function itemNoteEvent(doNo: string, before: string | null, after: string | null): string {
  const flat = (n: string) => n.split("\n").join(" / ");
  const was = before ? ` (was: ${flat(before)})` : "";
  return after ? `${doNo} remarks: ${flat(after)}${was}` : `${doNo} remarks cleared${was}`;
}

/** The saved remarks, one per line. */
export const itemNoteLines = (note: string | null | undefined) => (note ?? "").split("\n").filter((l) => l.trim());

type Who = { role: string; branch: string | null };
type Job = { do_no: string; status: string; branch: string | null; helper_branch?: string | null; cancelled?: boolean | null };

/** Admins (an admin with a branch: that branch only), or staff of the branch delivering it (or helping deliver it); any DO, until delivered. */
export function canEditItemNote(j: Job, who: Who): boolean {
  if (j.status === "delivered" || j.cancelled) return false;
  // Admins without a branch: every DO (canPlan); an admin with a branch: only that branch's, like a dispatcher.
  return (who.role === "admin" || who.role === "dispatcher") && canPlan(who.branch, j.branch, j.helper_branch);
}
