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

const sameDebtor = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * DOs whose debtor was changed in AutoCount: they take the new customer's phone, so calls and the
 * "delivered" WhatsApp don't go to the old customer. Otherwise the phone is only set when a DO first
 * arrives (the office may have fixed it). A DO saved before debtor codes were kept (null) isn't counted:
 * its code is only filled in. The new phone can be null (the new customer has none): still better than
 * the old customer's.
 */
export function debtorChanges(
  saved: Map<string, { debtor_code: string | null; contact_phone: string | null }>,
  incoming: AcDeliveryOrder[]
): { do_no: string; from: string; to: string; phone: string | null; old_phone: string | null }[] {
  return incoming.flatMap((r) => {
    const s = saved.get(r.doc_no);
    if (!s?.debtor_code || !r.debtor_code || sameDebtor(s.debtor_code, r.debtor_code)) return [];
    return [{ do_no: r.doc_no, from: s.debtor_code, to: r.debtor_code.trim(), phone: r.phone, old_phone: s.contact_phone }];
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
