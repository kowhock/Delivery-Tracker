import { describe, expect, it } from "vitest";
import { ITEM_NOTE_MAX, canEditItemNote, cleanItemNote, isIcbDo, itemNoteEvent, itemNoteLines } from "./item-note";

describe("isIcbDo", () => {
  it("is true only for M- invoices", () => {
    expect(isIcbDo("M-PT-00000483")).toBe(true);
    expect(isIcbDo(" m-gp-00003806")).toBe(true);
    expect(isIcbDo("PDD-00046254")).toBe(false);
    expect(isIcbDo("SDO-000123")).toBe(false);
    expect(isIcbDo(null)).toBe(false);
  });
});

describe("cleanItemNote", () => {
  it("trims lines and drops blank ones", () => {
    expect(cleanItemNote("  Cement x 1 bag \r\n\n\nBRC A6   x 2 pcs\n  ")).toBe("Cement x 1 bag\nBRC A6 x 2 pcs");
  });
  it("is null when nothing is typed", () => {
    expect(cleanItemNote("")).toBeNull();
    expect(cleanItemNote(" \n \n")).toBeNull();
    expect(cleanItemNote(null)).toBeNull();
  });
  it("takes any wording, no number checks", () => {
    expect(cleanItemNote("Simen 1.5 bag\n１ roll wire")).toBe("Simen 1.5 bag\n１ roll wire");
  });
  it("refuses too much", () => {
    expect(() => cleanItemNote("x".repeat(ITEM_NOTE_MAX + 1))).toThrow(/at most/);
    expect(() => cleanItemNote(Array(41).fill("Cement").join("\n"))).toThrow(/lines/);
  });
});

describe("itemNoteLines", () => {
  it("splits the saved note", () => {
    expect(itemNoteLines("Cement x 1 bag\nBRC A6 x 2 pcs")).toEqual(["Cement x 1 bag", "BRC A6 x 2 pcs"]);
    expect(itemNoteLines(null)).toEqual([]);
  });
});

describe("canEditItemNote", () => {
  const job = { do_no: "M-PT-00000483", status: "assigned", branch: "PT", helper_branch: null };
  const admin = { role: "admin", branch: null };
  const pt = { role: "dispatcher", branch: "PT" };
  const gp = { role: "dispatcher", branch: "GP" };
  it("lets admins and the delivering branch edit", () => {
    expect(canEditItemNote(job, admin)).toBe(true);
    expect(canEditItemNote(job, pt)).toBe(true);
    expect(canEditItemNote(job, gp)).toBe(false);
  });
  it("keeps an admin with a branch to that branch", () => {
    expect(canEditItemNote(job, { role: "admin", branch: "GLG" })).toBe(false);
    expect(canEditItemNote(job, { role: "admin", branch: "PT" })).toBe(true);
  });
  it("lets the branch it was handed over to edit", () => {
    expect(canEditItemNote({ ...job, helper_branch: "GP" }, gp)).toBe(true);
  });
  it("is open until delivered, then locked", () => {
    for (const status of ["pending", "assigned", "out_for_delivery", "failed"]) expect(canEditItemNote({ ...job, status }, pt)).toBe(true);
    expect(canEditItemNote({ ...job, status: "delivered" }, admin)).toBe(false);
  });
  it("works on any DO, never for drivers, never on cancelled ones", () => {
    expect(canEditItemNote({ ...job, do_no: "PTD-00012345" }, admin)).toBe(true);
    expect(canEditItemNote({ ...job, do_no: "SDO-000123" }, pt)).toBe(true);
    expect(canEditItemNote(job, { role: "driver", branch: "PT" })).toBe(false);
    expect(canEditItemNote({ ...job, cancelled: true }, admin)).toBe(false);
  });
});

describe("remarks in the work history", () => {
  it("records what was typed, and what it replaced", () => {
    expect(itemNoteEvent("M-DO-1", null, "2 bags short\ncall first")).toBe("M-DO-1 remarks: 2 bags short / call first");
    expect(itemNoteEvent("M-DO-1", "call first", "call after 3pm")).toBe("M-DO-1 remarks: call after 3pm (was: call first)");
    expect(itemNoteEvent("M-DO-1", "a\nb", null)).toBe("M-DO-1 remarks cleared (was: a / b)");
  });
});
