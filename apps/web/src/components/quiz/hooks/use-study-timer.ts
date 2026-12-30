import { useEffect, useRef, useSyncExternalStore } from "react";

export const IDLE_TIMEOUT_MS = 3 * 60 * 1000;
const PAUSE_REASON_PRIORITY = ["manual", "away", "idle", "focus"] as const;

export type PauseReason = (typeof PAUSE_REASON_PRIORITY)[number];

const ACTIVITY_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchstart",
  "scroll",
] as const;

export function createTimerStore(initial: number, createdAt = Date.now()) {
  let studyTime = initial;
  let startTime = createdAt - initial * 1000;
  let runningSince = createdAt;
  let lastActivity = createdAt;
  const pauseReasons = new Set<PauseReason>();
  const listeners = new Set<() => void>();

  const notifyListeners = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const isRunning = () => pauseReasons.size === 0;

  const freezeAt = (at: number) => {
    const effectiveAt = Math.max(at, runningSince);
    studyTime = Math.max(0, Math.floor((effectiveAt - startTime) / 1000));
  };

  const pause = (reason: PauseReason, at = Date.now()) => {
    if (pauseReasons.has(reason)) {
      return;
    }
    if (isRunning()) {
      freezeAt(at);
    }
    pauseReasons.add(reason);
    notifyListeners();
  };

  const resume = (reason: PauseReason, now = Date.now()) => {
    if (!pauseReasons.delete(reason)) {
      return;
    }
    if (isRunning()) {
      startTime = now - studyTime * 1000;
      runningSince = now;
      lastActivity = now;
    }
    notifyListeners();
  };

  const isIdle = (now: number) =>
    now - Math.max(lastActivity, runningSince) >= IDLE_TIMEOUT_MS;

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return studyTime;
    },
    getPauseReason(): PauseReason | null {
      return PAUSE_REASON_PRIORITY.find((r) => pauseReasons.has(r)) ?? null;
    },
    isPaused(reason?: PauseReason) {
      return reason === undefined ? !isRunning() : pauseReasons.has(reason);
    },
    getStartTime(now = Date.now()) {
      return isRunning() ? startTime : now - studyTime * 1000;
    },
    setStartTime(time: number) {
      startTime = time;
      if (!isRunning()) {
        freezeAt(Date.now());
      }
    },
    pause,
    resume,
    toggleManualPause() {
      if (pauseReasons.has("manual")) {
        resume("manual");
      } else {
        pause("manual");
      }
    },
    recordActivity(now = Date.now()) {
      if (isRunning() && isIdle(now)) {
        // Time spent idle before this activity was noticed does not count.
        pause("idle", lastActivity);
      }
      lastActivity = now;
      resume("idle", now);
    },
    tick(now = Date.now()) {
      if (!isRunning()) {
        return;
      }
      if (isIdle(now)) {
        pause("idle", lastActivity);
        return;
      }
      const newTime = Math.floor((now - startTime) / 1000);
      if (newTime !== studyTime) {
        studyTime = newTime;
        notifyListeners();
      }
    },
    setFromLoaded(time: number, newStartTime?: number) {
      const now = Date.now();
      studyTime = time;
      startTime = newStartTime ?? now - time * 1000;
      runningSince = now;
      notifyListeners();
    },
    reset(time: number, newStartTime: number) {
      studyTime = time;
      startTime = newStartTime;
      runningSince = Date.now();
      notifyListeners();
    },
  };
}

export type TimerStore = ReturnType<typeof createTimerStore>;

function useAutoPause(store: TimerStore, enabled: boolean) {
  useEffect(() => {
    if (!enabled) {
      return;
    }

    const syncAway = () => {
      if (document.hidden || !document.hasFocus()) {
        store.pause("away");
      } else {
        store.resume("away");
      }
    };

    // Focus moving into an iframe blurs the window but keeps the document focused.
    let blurCheck: number | null = null;
    const handleBlur = () => {
      if (blurCheck !== null) {
        clearTimeout(blurCheck);
      }
      blurCheck = window.setTimeout(() => {
        blurCheck = null;
        syncAway();
      }, 0);
    };

    const handleActivity = () => {
      if (!store.isPaused("away")) {
        store.recordActivity();
      }
    };

    syncAway();
    document.addEventListener("visibilitychange", syncAway);
    window.addEventListener("focus", syncAway);
    window.addEventListener("blur", handleBlur);
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, handleActivity, {
        capture: true,
        passive: true,
      });
    }

    return () => {
      if (blurCheck !== null) {
        clearTimeout(blurCheck);
      }
      document.removeEventListener("visibilitychange", syncAway);
      window.removeEventListener("focus", syncAway);
      window.removeEventListener("blur", handleBlur);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, handleActivity, { capture: true });
      }
      store.resume("away");
      store.resume("idle");
    };
  }, [enabled, store]);
}

export function useStudyTimer(isFinished: boolean, initial = 0) {
  const storeRef = useRef<TimerStore | null>(null);
  storeRef.current ??= createTimerStore(initial);
  const store = storeRef.current;

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isFinished && timerRef.current === null) {
      timerRef.current = window.setInterval(() => {
        store.tick();
      }, 1000);
    }
    if (isFinished && timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current != null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isFinished, store]);

  useAutoPause(store, !isFinished);

  const setFromLoaded = (time: number, startTime?: number) => {
    store.setFromLoaded(time, startTime);
  };

  const getStartTime = () => store.getStartTime();

  return {
    store,
    setFromLoaded,
    getStartTime,
  } as const;
}

export function useStudyTimeValue(store: TimerStore): number {
  return useSyncExternalStore(
    (callback) => store.subscribe(callback),
    () => store.getSnapshot(),
    () => store.getSnapshot(),
  );
}

export function useTimerPauseReason(store: TimerStore): PauseReason | null {
  return useSyncExternalStore(
    (callback) => store.subscribe(callback),
    () => store.getPauseReason(),
    () => null,
  );
}
