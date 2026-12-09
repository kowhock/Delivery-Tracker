import { describe, expect, it } from "vitest";
import { addDays, dateRange, dayLabel, driverLabel, fmtMoney, fmtTime, isMobile, mapAddress, mapsLinks, normalizePhone, parseTime, firstMobile, phoneTail, splitPhones, weekRange } from "./format";

describe("normalizePhone", () => {
  it.each([
    ["012-345 6789", "60123456789"],
    ["+6012 3456789", "60123456789"],
    ["12-3456789", "60123456789"],
    ["011-2345 6789", "601123456789"],
    ["03-1234 5678", "60312345678"],
    ["012-3456789 / 03-12345678", "60123456789"],
    ["012-3456789 or 019-8765432", "60123456789"],
  ])("%s → %s", (raw, want) => {
    expect(normalizePhone(raw)).toBe(want);
  });

  it.each([null, undefined, "", "abc", "123"])("returns null for %s", (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe("foreign numbers", () => {
  it.each([
    ["+65 9123 4567", "6591234567"], // Singapore
    ["65 9123 4567", "6591234567"], // 61–69 need no "+": Malaysian numbers never start like that
    ["+62 812-3456-7890", "6281234567890"], // Indonesia
    ["62812 3456 7890", "6281234567890"],
    ["+66 81 234 5678", "66812345678"], // Thailand
    ["+673 712 3456", "6737123456"], // Brunei
    ["+86 138 1234 5678", "8613812345678"], // China
    ["0086 138 1234 5678", "8613812345678"],
    ["+852 9123 4567", "85291234567"], // Hong Kong
    ["+1 (415) 555-0123", "14155550123"], // USA
    ["Mr Wang +86 138 1234 5678", "8613812345678"],
  ])("%s → %s", (raw, want) => {
    expect(normalizePhone(raw)).toBe(want);
  });
  it("other country codes need the + (86-123456 could be a Bintulu landline)", () => {
    expect(normalizePhone("86 138 1234 5678")).toBeNull();
    expect(normalizePhone("138 1234 5678")).toBeNull();
    expect(normalizePhone("+86 12")).toBeNull(); // too short
  });
  it("Malaysian numbers read the same as before, with or without +", () => {
    expect(normalizePhone("+60 12-345 6789")).toBe("60123456789");
    expect(normalizePhone("0060 12-345 6789")).toBe("60123456789");
    expect(normalizePhone("+012-345 6789")).toBe("60123456789"); // stray +
    expect(normalizePhone("+60 3-1234 5678")).toBe("60312345678");
    expect(normalizePhone("+60 12")).toBeNull();
  });
  it("foreign numbers get WhatsApp; Malaysian landlines still don't", () => {
    expect(isMobile("6591234567")).toBe(true);
    expect(isMobile("8613812345678")).toBe(true);
    expect(isMobile("60312345678")).toBe(false);
    expect(firstMobile("03-1234 5678 / +65 9123 4567")).toBe("6591234567");
    expect(splitPhones("012-3456789 / +86 138 1234 5678")).toEqual(["60123456789", "8613812345678"]);
  });
});

describe("isMobile", () => {
  it("accepts 601x numbers and rejects landlines", () => {
    expect(isMobile("60123456789")).toBe(true);
    expect(isMobile("601123456789")).toBe(true);
    expect(isMobile("60312345678")).toBe(false);
    expect(isMobile(null)).toBe(false);
  });
});

describe("dates", () => {
  it("weekRange runs Monday to Sunday", () => {
    expect(weekRange("2026-10-27")).toEqual(["2026-10-26", "2026-11-01"]); // Tuesday
    expect(weekRange("2026-11-01")).toEqual(["2026-10-26", "2026-11-01"]); // Sunday
    expect(weekRange("2026-10-26")).toEqual(["2026-10-26", "2026-11-01"]); // Monday
  });

  it("dateRange includes both ends and stops at max", () => {
    expect(dateRange("2026-10-30", "2026-11-02")).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(dateRange("2026-01-01", "2026-12-31", 3)).toHaveLength(3);
    expect(dateRange("2026-10-05", "2026-10-01")).toEqual([]);
  });

  it("addDays crosses months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("fmtTime shows Malaysia time, whatever the computer's timezone", () => {
    expect(fmtTime("2026-10-27T06:15:00Z")).toBe("2:15pm");
    expect(fmtTime("2026-10-27T01:05:00+08:00")).toBe("1:05am");
    expect(fmtTime(null)).toBe("");
  });

  it("dayLabel names today and tomorrow", () => {
    expect(dayLabel("2026-10-27", "2026-10-27")).toMatch(/^Today · 27 Oct$/);
    expect(dayLabel("2026-10-28", "2026-10-27")).toMatch(/^Tomorrow · 28 Oct$/);
    expect(dayLabel("2026-10-30", "2026-10-27")).toMatch(/^Fri · 30 Oct$/);
    // Staff screens in Chinese pass their own words and locale.
    expect(dayLabel("2026-10-27", "2026-10-27", { today: "今天", tomorrow: "明天" }, "zh-CN")).toBe("今天 · 10月27日");
    expect(dayLabel("2026-10-30", "2026-10-27", { today: "今天", tomorrow: "明天" }, "zh-CN")).toBe("周五 · 10月30日");
  });
});

describe("addresses and labels", () => {
  it("mapAddress prefers the office-typed address unless it's blank", () => {
    expect(mapAddress({ address: "A", map_address: "B" })).toBe("B");
    expect(mapAddress({ address: "A", map_address: "  " })).toBe("A");
    expect(mapAddress({ address: "A" })).toBe("A");
  });

  it("mapsLinks uses coordinates when known, else the encoded address", () => {
    expect(mapsLinks("x", { lat: 1.5, lng: 103.7 }).waze).toBe("https://waze.com/ul?ll=1.5,103.7&navigate=yes");
    expect(mapsLinks("Jalan 1, JB").google).toBe("https://www.google.com/maps/search/?api=1&query=Jalan%201%2C%20JB");
  });

  it("driverLabel adds the lorry number when there is one", () => {
    expect(driverLabel({ full_name: "Azli", lorry_no: "93" })).toBe("Azli · Lorry 93");
    expect(driverLabel({ full_name: "Azli", lorry_no: null })).toBe("Azli");
  });

  it("fmtMoney shows ringgit with two decimals", () => {
    expect(fmtMoney(1234.5)).toBe("RM 1,234.50");
    expect(fmtMoney(null)).toBe("—");
  });
});

describe("parseTime", () => {
  it.each([
    ["14:30", "14:30"],
    ["1430", "14:30"],
    ["2.30pm", "14:30"],
    ["2:30 PM", "14:30"],
    ["9am", "09:00"],
    ["12am", "00:00"],
    ["12:15pm", "12:15"],
    [" 8:05 ", "08:05"],
  ])("%s → %s", (raw, want) => expect(parseTime(raw)).toBe(want));

  it.each(["", "25:00", "13pm", "9:75", "noon"])("rejects %j", (raw) => expect(parseTime(raw)).toBeNull());
});

describe("splitPhones", () => {
  it("lists every number in one AutoCount phone field", () => {
    expect(splitPhones("011-20678939/011-25735119")).toEqual(["601120678939", "601125735119"]);
    expect(splitPhones("012-3456789, 03-1234 5678 or 019-8765432")).toEqual(["60123456789", "60312345678", "60198765432"]);
    expect(splitPhones("012-3456789 & 013-3456789")).toEqual(["60123456789", "60133456789"]);
  });
  it("drops names and repeats, and parts that aren't numbers", () => {
    expect(splitPhones("012-7165113-MR CHIA")).toEqual(["60127165113"]);
    expect(splitPhones("012-7165113 / 0127165113 / MR CHIA")).toEqual(["60127165113"]);
    expect(splitPhones(null)).toEqual([]);
    expect(splitPhones("-")).toEqual([]);
  });
});

describe("firstMobile", () => {
  it("is the first number that can get WhatsApp, skipping a landline in front", () => {
    expect(firstMobile("011-20678939/011-25735119")).toBe("601120678939");
    expect(firstMobile("03-1234 5678 / 012-3456789")).toBe("60123456789");
    expect(firstMobile("03-1234 5678")).toBeNull();
  });
  it("shows the last digits to tell numbers apart", () => {
    expect(phoneTail("601120678939")).toBe("…8939");
  });
});
