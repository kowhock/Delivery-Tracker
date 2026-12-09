import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { importAcDeliveryOrders } from "./autocount";
import type { AcDeliveryOrder } from "./autocount-rows";

/**
 * A pretend Supabase: answers reads from `saved` (DOs already in the app) and records every write and
 * rpc call, so the tests can see what one sync save sends to the database.
 */
function fakeDb(saved: Record<string, unknown>[], opts: { linksForMissing?: boolean } = {}) {
  const writes: { table: string; op: string; rows?: unknown }[] = [];
  const rpcs: { name: string; args?: unknown }[] = [];
  let nextId = 100;
  const builder = (table: string) => {
    let op = "select";
    let rows: unknown;
    let returning = false;
    let filterVals: string[] = [];
    const q = {
      select: () => ((op !== "select" ? (returning = true) : null), q),
      insert: (r: unknown) => ((op = "insert"), (rows = r), q),
      upsert: (r: unknown) => ((op = "upsert"), (rows = r), q),
      delete: () => ((op = "delete"), q),
      in: (_c: string, v: string[]) => ((filterVals = v), q),
      then: (res: (v: unknown) => void) => {
        if (op !== "select") writes.push({ table, op, rows });
        let data: unknown = [];
        if (op === "select" && table === "delivery_orders") data = saved.filter((d) => filterVals.includes(d.do_no as string));
        if (returning) data = (rows as { do_no: string }[]).map((r) => ({ id: saved.find((d) => d.do_no === r.do_no)?.id ?? `new-${nextId++}`, do_no: r.do_no }));
        return res({ data, error: null });
      },
    };
    return q;
  };
  const supabase = {
    from: builder,
    rpc: async (name: string, args?: unknown) => {
      rpcs.push({ name, args });
      if (name === "sync_autocount_links_for" && opts.linksForMissing) return { error: { code: "PGRST202", message: "not found" } };
      return { error: null };
    },
  };
  return { supabase: supabase as unknown as Parameters<typeof importAcDeliveryOrders>[0], writes, rpcs };
}

const ac = (doc_no: string, o: Partial<AcDeliveryOrder> = {}): AcDeliveryOrder => ({
  doc_no, date: "2026-12-09", debtor_code: "300A/001", debtor_name: "ABC Hardware", sales_location: "GP",
  delivery_address: "1 Jalan A", phone: "0111", transfer_from: "SO-1", transfer_to: null, ref: null,
  total: 120.5, created_user: "ADMIN", cancelled: false, book_branch: "GP", items: [{ item_code: "C", description: null, uom: "BAG", qty: 2 }],
  ...o,
}) as AcDeliveryOrder;

// What the app has for GPD-1 after an earlier sync of the same AutoCount DO.
const savedAs = (id: string, r: AcDeliveryOrder) => ({
  id, do_no: r.doc_no, so_no: "SO-1", customer_name: r.debtor_name, debtor_code: r.debtor_code, contact_phone: r.phone,
  address: r.delivery_address, branch: "GP", sales_branch: "GP", doc_date: r.date, ref: r.ref, total: "120.50",
  subtotal: null, invoice_no: r.transfer_to, created_user: r.created_user, cancelled: r.cancelled, source: "autocount",
});

describe("importAcDeliveryOrders: fewer writes (2026-12-09 504s)", () => {
  it("doesn't rewrite a DO AutoCount didn't change, but still refreshes its items and links", async () => {
    const r = ac("GPD-1");
    const { supabase, writes, rpcs } = fakeDb([savedAs("id-1", r)]);
    const out = await importAcDeliveryOrders(supabase, [r]);
    expect(out.errors).toEqual([]);
    expect(writes.filter((w) => w.table === "delivery_orders")).toEqual([]);
    expect(writes.some((w) => w.table === "do_items" && w.op === "insert")).toBe(true);
    expect(writes.some((w) => w.table === "do_sales_orders" && w.op === "insert")).toBe(true);
    expect(out.updated).toEqual(["GPD-1"]);
    expect(rpcs).toEqual([{ name: "sync_autocount_links_for", args: { p_do_ids: ["id-1"] } }]);
  });

  it("writes a DO that did change, and new ones; links only the DOs saved", async () => {
    const r = ac("GPD-1");
    const { supabase, writes, rpcs } = fakeDb([savedAs("id-1", r), savedAs("id-2", ac("GPD-2"))]);
    const out = await importAcDeliveryOrders(supabase, [ac("GPD-1", { delivery_address: "2 Jalan B" }), ac("GPD-2"), ac("GPD-3")]);
    expect(out.errors).toEqual([]);
    const upserted = writes.filter((w) => w.table === "delivery_orders" && w.op === "upsert").flatMap((w) => w.rows as { do_no: string }[]);
    expect(upserted.map((x) => x.do_no)).toEqual(["GPD-1"]); // GPD-2 unchanged
    const inserted = writes.filter((w) => w.table === "delivery_orders" && w.op === "insert").flatMap((w) => w.rows as { do_no: string }[]);
    expect(inserted.map((x) => x.do_no)).toEqual(["GPD-3"]);
    expect(rpcs).toHaveLength(1);
    expect(rpcs[0].name).toBe("sync_autocount_links_for");
    const ids = (rpcs[0].args as { p_do_ids: string[] }).p_do_ids;
    expect(out.created).toEqual(["GPD-3"]);
    expect(ids).toHaveLength(3); // GPD-1, GPD-2 and the new GPD-3: nothing else
    expect(ids).toEqual(expect.arrayContaining(["id-1", "id-2"]));
  });

  it("a phone change is still written and noted in the DO's history", async () => {
    const r = ac("GPD-1");
    const { supabase, writes } = fakeDb([savedAs("id-1", r)]);
    await importAcDeliveryOrders(supabase, [ac("GPD-1", { phone: "0122" })]);
    expect(writes.some((w) => w.table === "delivery_orders" && w.op === "upsert")).toBe(true);
    expect(writes.some((w) => w.table === "status_events" && JSON.stringify(w.rows).includes("phone_changed"))).toBe(true);
  });

  it("falls back to the full linking pass if the database doesn't have the new function yet", async () => {
    const { supabase, rpcs } = fakeDb([], { linksForMissing: true });
    const out = await importAcDeliveryOrders(supabase, [ac("GPD-9")]);
    expect(out.errors).toEqual([]);
    expect(rpcs.map((x) => x.name)).toEqual(["sync_autocount_links_for", "sync_autocount_links"]);
  });
});
