/**
 * AutoCount documents in one clean shape. The AutoCount API (lib/autocount-api.ts)
 * is mapped to these types and fed to the import in lib/autocount.ts.
 */

export type AcSalesOrder = {
  doc_no: string;
  date: string | null; // YYYY-MM-DD
  debtor_code: string | null;
  debtor_name: string | null;
  delivery_phone: string | null;
  sales_location: string | null;
  agent: string | null;
  credit_term: string | null;
  transfer_to: string | null; // DO number(s), "GPD-1, GPD-2"
  total: number | null;
  remark: string | null;
  delivery_address: string | null;
  created_user: string | null;
  created_time: string | null; // ISO with +08:00
  icb_from_po: string | null;
};

export type AcDeliveryOrder = {
  doc_no: string;
  date: string | null;
  debtor_code: string | null;
  debtor_name: string | null;
  sales_location: string | null;
  delivery_address: string | null;
  transfer_from: string | null; // SO number(s)
  transfer_to: string | null; // invoice number
  ref: string | null;
  phone: string | null;
  created_user: string | null;
  total: number | null;
  subtotal?: number | null; // before tax
  cancelled: boolean;
  items?: AcItem[];
  /** Read from a branch's own account book: that branch delivers and sold it. Unset = work it out from the DO number. */
  book_branch?: string;
};

export type AcItem = { item_code: string; description: string | null; uom: string | null; qty: number; amount?: number | null /* line SubTotal, before tax */ };

const norm = (v: string | null | undefined) => v?.trim().toUpperCase() || null;

/**
 * DOs whose phone (or debtor) is different in AutoCount from what the app has. The sync always takes
 * AutoCount's phone; this only says which DOs to note in their history, so the office can see why the
 * number changed. A changed debtor is noted with it (not for a DO saved before debtor codes were kept:
 * filling in its code isn't a change of customer).
 */
export function phoneChanges(
  saved: Map<string, { debtor_code: string | null; contact_phone: string | null }>,
  incoming: AcDeliveryOrder[]
): { do_no: string; phone: string | null; old_phone: string | null; debtor: { from: string; to: string } | null }[] {
  return incoming.flatMap((r) => {
    const s = saved.get(r.doc_no);
    if (!s) return [];
    const debtor = s.debtor_code && r.debtor_code && norm(s.debtor_code) !== norm(r.debtor_code)
      ? { from: s.debtor_code, to: r.debtor_code.trim() } : null;
    if ((s.contact_phone?.trim() || null) === (r.phone?.trim() || null)) return [];
    return [{ do_no: r.doc_no, phone: r.phone, old_phone: s.contact_phone, debtor }];
  });
}

export type AcImportResult = {
  created: string[];
  updated: string[];
  warnings: string[];
  errors: string[];
  notes?: string[];
};

/** "GPD-00044685, GPD-00044686" → ["GPD-00044685", "GPD-00044686"] */
export function splitDocNos(v: string | null | undefined): string[] {
  return [...new Set((v ?? "").split(/[,;\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))];
}
