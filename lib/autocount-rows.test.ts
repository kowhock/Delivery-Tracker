import { describe, expect, it } from "vitest";
import { phoneChanges, type AcDeliveryOrder } from "./autocount-rows";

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
