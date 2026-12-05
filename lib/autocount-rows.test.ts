import { describe, expect, it } from "vitest";
import { debtorChanges, type AcDeliveryOrder } from "./autocount-rows";

const doRow = (doc_no: string, debtor_code: string | null, phone: string | null): AcDeliveryOrder => ({
  doc_no, debtor_code, phone,
  date: "2026-12-05", debtor_name: "X", sales_location: null, delivery_address: null,
  transfer_from: null, transfer_to: null, ref: null, created_user: null, total: null, cancelled: false,
});
const saved = (entries: [string, string | null, string | null][]) =>
  new Map(entries.map(([no, debtor_code, contact_phone]) => [no, { debtor_code, contact_phone }]));

describe("debtorChanges", () => {
  it("takes the new customer's phone when the debtor changes", () => {
    expect(debtorChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", "300G/005", "0122")])).toEqual([
      { do_no: "GPD-1", from: "300M/119", to: "300G/005", phone: "0122", old_phone: "0111" },
    ]);
  });

  it("leaves the phone alone when the debtor is the same (the office may have fixed it)", () => {
    expect(debtorChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", "300M/119", "0999")])).toEqual([]);
  });

  it("ignores case and spaces in the debtor code", () => {
    expect(debtorChanges(saved([["GPD-1", "300m/119 ", "0111"]]), [doRow("GPD-1", " 300M/119", "0999")])).toEqual([]);
  });

  it("doesn't count DOs saved before debtor codes were kept: their phone isn't rewritten", () => {
    expect(debtorChanges(saved([["GPD-1", null, "0111"]]), [doRow("GPD-1", "300G/005", "0122")])).toEqual([]);
  });

  it("doesn't count a DO that arrives without a debtor code", () => {
    expect(debtorChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", null, "0122")])).toEqual([]);
  });

  it("clears the phone when the new customer has none, rather than keep the old customer's", () => {
    expect(debtorChanges(saved([["GPD-1", "300M/119", "0111"]]), [doRow("GPD-1", "300G/005", null)])[0].phone).toBeNull();
  });

  it("skips DOs that aren't saved yet (new DOs take their phone on insert)", () => {
    expect(debtorChanges(saved([]), [doRow("GPD-2", "300G/005", "0122")])).toEqual([]);
  });
});
