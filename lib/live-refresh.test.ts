import { describe, expect, it } from "vitest";
import { IDLE_MS, JITTER_MAX_MS, JITTER_MIN_MS, MIN_GAP_MS, isIdle, refreshDelay } from "./live-refresh";

describe("refreshDelay", () => {
  const now = 1_000_000;
  it("waits a random 2–6 s, so open pages don't all reload together", () => {
    expect(refreshDelay(now, 0, 0)).toBe(JITTER_MIN_MS);
    expect(refreshDelay(now, 0, 1)).toBe(JITTER_MAX_MS);
    expect(refreshDelay(now, 0, 0.5)).toBe(4_000);
  });
  it("at most one reload every 15 s", () => {
    expect(refreshDelay(now, now - 1_000, 0)).toBe(MIN_GAP_MS - 1_000); // reloaded 1 s ago: wait 14 s
    expect(refreshDelay(now, now - 14_000, 0)).toBe(JITTER_MIN_MS); // 1 s left of the gap: the jitter is longer
    expect(refreshDelay(now, now - 60_000, 0)).toBe(JITTER_MIN_MS);
  });
});

describe("isIdle", () => {
  it("after 10 minutes untouched", () => {
    expect(isIdle(IDLE_MS, 0)).toBe(true);
    expect(isIdle(IDLE_MS - 1, 0)).toBe(false);
  });
});
