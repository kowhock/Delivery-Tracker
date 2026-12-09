import { describe, expect, it } from "vitest";
import { fullLinkPassDue, phoneChanges, sameValues, type AcDeliveryOrder } from "./autocount-rows";

const doRow = (doc_no: string, debtor_code: string | null, phone: string | null): AcDeliveryOrder => ({
  doc_no, debtor_code, phone,
  date: "2026-12-05", debtor_name: "X", sales_location: null, delivery_address: null,
  transfer_from: null, transfer_to: null, ref: null, created_user: null, total: null, cancelled: false,
});
const saved = (entries: [string, string | null, string | null][]) =>
  new Map(entries.map(([no, debtor_code, contact_phone]) => [no, { debtor_code, contact_phone }]));

describe("phoneChanges", () => {
  it("notes a phone edited in AutoCount on the same debtor (cash sales: the phone is the customer)", () => {
    expect(phoneChanges(saved([["PTD-1", "3000/P43", "017-7013185"]]), [doRow("PTD-1", "3000/P43", "011-20678939/011-25735119")])).toEqual([
      { do_no: "PTD-1", phone: "011-20678939/011-25735119", old_phone: "017-7013185", debtor: null },
    ]);
  });

  it("notes the debtor too when the customer changed", () => {
    expect(phoneChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", "300G/005", "0122")])).toEqual([
      { do_no: "GPD-1", phone: "0122", old_phone: "0111", debtor: { from: "300M/119", to: "300G/005" } },
    ]);
  });

  it("notes nothing when the phone is the same (spaces don't count)", () => {
    expect(phoneChanges(saved([["GPD-1", "300M/119", " 0111 "]]), [doRow("GPD-1", "300G/005", "0111")])).toEqual([]);
    expect(phoneChanges(saved([["GPD-1", "300M/119", ""]]), [doRow("GPD-1", "300M/119", null)])).toEqual([]);
  });

  it("notes a phone cleared in AutoCount", () => {
    expect(phoneChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", "300M/119", null)])[0]).toMatchObject({ phone: null, old_phone: "0111" });
  });

  it("isn't a change of customer when the DO had no debtor code saved yet, or none arrives", () => {
    expect(phoneChanges(saved([["GPD-1", null, "0111"]]), [doRow("GPD-1", "300G/005", "0122")])[0].debtor).toBeNull();
    expect(phoneChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", null, "0122")])[0].debtor).toBeNull();
  });

  it("ignores case and spaces in the debtor code", () => {
    expect(phoneChanges(saved([["GPD-1", "300m/119 ", "0111"]]), [doRow("GPD-1", " 300M/119", "0122")])[0].debtor).toBeNull();
  });

  it("skips DOs that aren't saved yet (new DOs take their phone on insert)", () => {
    expect(phoneChanges(saved([]), [doRow("GPD-2", "300G/005", "0122")])).toEqual([]);
  });
});

describe("sameValues (skip writing DOs AutoCount didn't change)", () => {
  const saved = { do_no: "GPD-1", total: "120.50", cancelled: false, ref: null, address: "1 Jalan A" };
  it("same values, numbers by value, null = missing", () => {
    expect(sameValues({ do_no: "GPD-1", total: 120.5, cancelled: false, ref: undefined, address: "1 Jalan A" }, saved)).toBe(true);
  });
  it("any difference is a change", () => {
    expect(sameValues({ do_no: "GPD-1", total: 121 }, saved)).toBe(false);
    expect(sameValues({ cancelled: true }, saved)).toBe(false);
    expect(sameValues({ ref: "PO 9" }, saved)).toBe(false);
    expect(sameValues({ address: "1 Jalan B" }, saved)).toBe(false);
    expect(sameValues({ total: null }, saved)).toBe(false);
  });
  it("not saved yet: write", () => {
    expect(sameValues({ do_no: "GPD-1" }, undefined)).toBe(false);
  });
  it("a column the read didn't return counts as a change", () => {
    expect(sameValues({ subtotal: 100 }, saved)).toBe(false);
  });
});

describe("fullLinkPassDue (nightly full SO ↔ DO linking)", () => {
  // Malaysia = UTC+8
  it("from 20:00 Malaysia time, once a day", () => {
    expect(fullLinkPassDue(null, new Date("2026-12-09T12:00:00Z"))).toBe(true); // 20:00 MY
    expect(fullLinkPassDue("2026-12-09", new Date("2026-12-09T13:00:00Z"))).toBe(false); // done today
    expect(fullLinkPassDue("2026-12-08", new Date("2026-12-09T15:59:00Z"))).toBe(true); // 23:59 MY
  });
  it("not during the working day", () => {
    expect(fullLinkPassDue(null, new Date("2026-12-09T03:00:00Z"))).toBe(false); // 11:00 MY
    expect(fullLinkPassDue("2026-12-08", new Date("2026-12-09T11:59:00Z"))).toBe(false); // 19:59 MY
  });
  it("uses the Malaysia day, not UTC", () => {
    // 2026-12-10 01:00 MY is still 2026-12-09 in UTC, and before 20:00: not due
    expect(fullLinkPassDue("2026-12-09", new Date("2026-12-09T17:00:00Z"))).toBe(false);
  });
});
