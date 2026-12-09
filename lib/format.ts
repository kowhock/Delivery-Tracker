const TZ = "Asia/Kuala_Lumpur";

/** Today's date in Malaysia as YYYY-MM-DD (servers usually run in UTC). */
export function todayMY(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

/** Monday and Sunday (YYYY-MM-DD) of the week containing `day`. */
export function weekRange(day: string): [string, string] {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const mon = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return [mon, d.toISOString().slice(0, 10)];
}

export function fmtDate(d: string | null | undefined, locale = "en-MY"): string {
  if (!d) return "—";
  return new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: d.length === 10 ? undefined : TZ,
  });
}

/** Every YYYY-MM-DD from `from` to `to` inclusive, capped at `max` days. */
export function dateRange(from: string, to: string, max = 31): string[] {
  const out: string[] = [];
  const d = new Date(from + "T00:00:00Z");
  while (out.length < max) {
    const s = d.toISOString().slice(0, 10);
    if (s > to) break;
    out.push(s);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function fmtDateTime(d: string): string {
  return new Date(d).toLocaleString("en-MY", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TZ,
  });
}

/** "2:15pm" in Malaysia time; "" when there's no time. */
export function fmtTime(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit", timeZone: TZ }).replace(" ", "").toLowerCase() : "";
}

export function fmtQty(n: number): string {
  return Number(n).toLocaleString("en-MY", { maximumFractionDigits: 2 });
}

const MY = /^60\d{8,10}$/;

/**
 * One number → WhatsApp format (country code + number, digits only: 60123456789), or null.
 * Anything that isn't a digit (dashes, a name) is dropped.
 * - Malaysian: "012-345 6789", "12-3456789", "+6012 3456789" → 60123456789.
 * - Foreign, with "+" or "00" in front: any country. "+86 138 1234 5678" / "0086 …" → 8613812345678.
 * - Foreign without "+": only codes 61–69 (Singapore 65, Indonesia 62, Thailand 66, Brunei 673…), which a
 *   Malaysian number never starts with. Others need the "+": "86-123456" could be a Bintulu (086) landline.
 */
function toMsisdn(part: string): string | null {
  const s = part.replace(/[^\d+]/g, "");
  let d = s.replace(/\D/g, "");
  const intl = s.startsWith("+") || d.startsWith("00");
  if (intl) {
    if (d.startsWith("00")) d = d.slice(2);
    if (d.startsWith("60")) return MY.test(d) ? d : null;
    if (/^[1-9]\d{7,14}$/.test(d)) return d; // E.164: at most 15 digits
    if (!d.startsWith("0")) return null;
    // "+012-…": a Malaysian number with a stray "+"; read it as one below.
  }
  if (d.startsWith("0")) d = "6" + d;
  else if (d.startsWith("1")) d = "60" + d;
  if (MY.test(d)) return d;
  return /^6[1-9]\d{8,12}$/.test(d) ? d : null;
}

const PHONE_SEPARATORS = /[\/,;&]|\bor\b/i;

/**
 * Turns messy phone numbers into WhatsApp format (60123456789; foreign ones keep their country code, see toMsisdn).
 * "012-345 6789", "+6012 3456789", "12-3456789" → "60123456789".
 * If several numbers are listed ("012-3456789 / 03-12345678") the first is used.
 * Returns null when nothing usable is found.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return toMsisdn(raw.split(PHONE_SEPARATORS)[0]);
}

/**
 * Every number in a phone field, in order, without repeats: AutoCount has one phone field, so a DO with two
 * numbers comes as "011-20678939/011-25735119". "012-7165113-MR CHIA" → just the number.
 */
export function splitPhones(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(PHONE_SEPARATORS)) {
    const n = toMsisdn(part);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** The first number that can get WhatsApp (a landline listed first is skipped), or null. */
export const firstMobile = (raw: string | null | undefined) => splitPhones(raw).find((n) => isMobile(n)) ?? null;

/** "601120678939" → "…8939": tells the buttons of two numbers apart. */
export const phoneTail = (n: string) => `…${n.slice(-4)}`;

/**
 * Can it get WhatsApp? Malaysian mobiles (601x…) yes, Malaysian landlines (603…) no. Foreign numbers: always
 * yes, since a foreign mobile can't be told from a landline here; WhatsApp says so if one isn't on it.
 */
export function isMobile(normalized: string | null): boolean {
  if (!normalized) return false;
  return normalized.startsWith("60") ? /^601\d{8,9}$/.test(normalized) : true;
}

/** The address to find on the map: the one the office typed in, else the delivery address. */
export const mapAddress = (d: { address: string | null; map_address?: string | null }) => d.map_address?.trim() || d.address;

/** Waze / Google Maps links. Pass `at` (the spot Google found) to navigate there exactly. */
export function mapsLinks(address: string, at?: { lat: number; lng: number } | null) {
  if (at) {
    const ll = `${at.lat},${at.lng}`;
    return {
      waze: `https://waze.com/ul?ll=${ll}&navigate=yes`,
      google: `https://www.google.com/maps/search/?api=1&query=${ll}`,
    };
  }
  const q = encodeURIComponent(address);
  return {
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
  };
}

/** "Azli · Lorry 93" — staff know lorries by number, so show it with the name. */
export function driverLabel(d: { full_name: string; lorry_no?: string | null }): string {
  return d.lorry_no ? `${d.full_name} · Lorry ${d.lorry_no}` : d.full_name;
}

export function fmtMoney(n: number | null | undefined): string {
  if (n == null) return "—";
  return "RM " + Number(n).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** YYYY-MM-DD plus `n` days. */
export function addDays(d: string, n: number): string {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** "Today · 7 Oct", "Tomorrow · 8 Oct", "Fri · 9 Oct". */
export function dayLabel(d: string, today: string, words = { today: "Today", tomorrow: "Tomorrow" }, locale = "en-MY"): string {
  const t = new Date(d + "T00:00:00Z");
  const short = t.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  if (d === today) return `${words.today} · ${short}`;
  if (d === addDays(today, 1)) return `${words.tomorrow} · ${short}`;
  return `${t.toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" })} · ${short}`;
}

/** A time typed on the trip form → "HH:MM" (24h), or null: "14:30", "1430", "2.30pm", "2:30 PM", "9am". */
export function parseTime(raw: string): string | null {
  const m = raw.trim().toUpperCase().match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(AM|PM)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "PM" ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
