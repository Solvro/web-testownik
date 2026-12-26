import { describe, expect, it } from "vitest";

import { IDLE_TIMEOUT_MS, createTimerStore } from "./use-study-timer";

const T0 = 1_000_000;

describe("createTimerStore", () => {
  it("counts time while running", () => {
    const store = createTimerStore(10, T0);
    store.tick(T0 + 5000);
    expect(store.getSnapshot()).toBe(15);
  });

  it("stops counting while paused and resumes from the frozen value", () => {
    const store = createTimerStore(0, T0);
    store.recordActivity(T0 + 4000);
    store.pause("manual", T0 + 4000);
    store.tick(T0 + 60_000);
    expect(store.getSnapshot()).toBe(4);

    store.resume("manual", T0 + 60_000);
    store.tick(T0 + 62_000);
    expect(store.getSnapshot()).toBe(6);
  });

  it("stays paused until every reason is cleared", () => {
    const store = createTimerStore(0, T0);
    store.pause("manual", T0);
    store.pause("away", T0);
    store.resume("away", T0 + 1000);
    expect(store.isPaused()).toBe(true);
    expect(store.getPauseReason()).toBe("manual");

    store.resume("manual", T0 + 2000);
    expect(store.isPaused()).toBe(false);
    expect(store.getPauseReason()).toBeNull();
  });

  it("toggles the manual pause", () => {
    const store = createTimerStore(0, T0);
    store.toggleManualPause();
    expect(store.getPauseReason()).toBe("manual");
    store.toggleManualPause();
    expect(store.isPaused()).toBe(false);
  });

  it("pauses on inactivity and drops the idle time", () => {
    const store = createTimerStore(0, T0);
    store.recordActivity(T0 + 10_000);
    store.tick(T0 + 10_000 + IDLE_TIMEOUT_MS);
    expect(store.getPauseReason()).toBe("idle");
    expect(store.getSnapshot()).toBe(10);

    store.recordActivity(T0 + 30 * 60 * 1000);
    expect(store.isPaused()).toBe(false);
    store.tick(T0 + 30 * 60 * 1000 + 3000);
    expect(store.getSnapshot()).toBe(13);
  });

  it("drops idle time when activity arrives before a tick, e.g. after sleep", () => {
    const store = createTimerStore(0, T0);
    store.recordActivity(T0 + 20_000);
    store.recordActivity(T0 + 20_000 + 2 * IDLE_TIMEOUT_MS);
    expect(store.isPaused()).toBe(false);
    store.tick(T0 + 20_000 + 2 * IDLE_TIMEOUT_MS + 1000);
    expect(store.getSnapshot()).toBe(21);
  });

  it("never takes back time counted before the last resume", () => {
    const store = createTimerStore(0, T0);
    store.tick(T0 + 30_000);
    store.pause("away", T0 + 30_000);
    store.resume("away", T0 + 30 * 60 * 1000);
    store.tick(T0 + 30 * 60 * 1000 + IDLE_TIMEOUT_MS);
    expect(store.getPauseReason()).toBe("idle");
    expect(store.getSnapshot()).toBe(30);
  });

  it("reports a start time consistent with the frozen value while paused", () => {
    const store = createTimerStore(0, T0);
    store.pause("manual", T0 + 5000);
    expect(store.getStartTime(T0 + 100_000)).toBe(T0 + 100_000 - 5000);
  });
});
