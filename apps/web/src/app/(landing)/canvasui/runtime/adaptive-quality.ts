/** Frames per verdict: long enough to outlast one garbage collection. */
const WINDOW = 45;
/** A gap this long is a hidden tab or a pause, not a slow frame. */
const PAUSE_MS = 250;
/** Under 50 fps the effect is costing the visitor smoothness. */
const SLOW_MS = 20;
/**
 * At the lowest level, below about 22 fps, the effect is not worth keeping.
 * Displays capped at 30 Hz to save power stay well clear of it.
 */
const HOPELESS_MS = 45;

export interface AdaptiveQuality {
  /** Multiplier for the effect's pixel ratio. */
  readonly scale: number;
  /** Feed the time between two consecutive frames; true if `scale` changed. */
  sample: (elapsed: number) => boolean;
  /** Forget the current window, e.g. when a loop restarts. */
  reset: () => void;
}

/**
 * Steps an effect's resolution down while the page misses frames, judged on
 * the median so single hitches do not count. It never steps back up: a level
 * that was too much once would only make the effect flicker between two looks.
 */
export function createAdaptiveQuality({
  levels = [1, 0.75, 0.5],
  onHopeless,
}: {
  levels?: readonly number[];
  /** Still far too slow at the last level. Called at most once. */
  onHopeless?: () => void;
} = {}): AdaptiveQuality {
  let level = 0;
  let gaveUp = false;
  let samples: number[] = [];

  return {
    get scale() {
      return levels[level];
    },
    sample(elapsed) {
      if (elapsed <= 0 || elapsed > PAUSE_MS || gaveUp) {
        return false;
      }
      samples.push(elapsed);
      if (samples.length < WINDOW) {
        return false;
      }
      const median = samples.toSorted((a, b) => a - b)[WINDOW >> 1];
      samples = [];
      if (level < levels.length - 1) {
        if (median > SLOW_MS) {
          level += 1;
          return true;
        }
      } else if (median > HOPELESS_MS) {
        gaveUp = true;
        onHopeless?.();
      }
      return false;
    },
    reset() {
      samples = [];
    },
  };
}
