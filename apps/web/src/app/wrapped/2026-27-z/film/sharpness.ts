/**
 * How sharp the picture may be on this device: a little less when pictures come
 * late for a while, and more again once they have been in time for some seconds.
 * Whoever was wrong to ask for more waits twice as long the next time.
 */
const LESS = 0.85;
const LEAST = 0.6;
/** So many late pictures, one after the other or nearly. */
const LATE = 24;
/** Milliseconds in time before it asks for more, and after which nobody goes back on it. */
const WAITS = 2500;
/** Milliseconds of a picture when there are only 30 a second. */
const LOCKED = 31;

export function createSharpness() {
  let quality = 1;
  let slow = 0;
  let fine = 0;
  let waits = WAITS;
  let raised = Infinity;
  /** Milliseconds and number of the pictures since the last change or good moment. */
  let [sum, count] = [0, 0];
  /** How long a picture took when it first asked for less. */
  let first = 0;
  let useless = false;
  return {
    get quality() {
      return quality;
    },
    /** A picture that took so many milliseconds; whether the size has to change. */
    took: (ms: number, most: number): boolean => {
      if (ms >= 120 || useless) {
        // Something else kept it waiting.
        return false;
      }
      const late = ms > most;
      raised += ms;
      slow = Math.max(0, slow + (late ? 1 : -0.5));
      [sum, count] = slow === 0 ? [0, 0] : [sum + ms, count + 1];
      fine = late ? Math.max(0, fine - 250) : fine + ms;
      if (slow > LATE && quality <= LEAST) {
        // A phone that saves power shows 30 pictures a second, however small they are.
        useless = sum / count > LOCKED && sum / count > first * 0.95;
        quality = useless ? 1 : quality;
        slow = 0;
        return useless;
      }
      if (slow > LATE) {
        first = quality === 1 ? sum / count : first;
        if (raised < WAITS) {
          waits *= 2;
        }
        quality *= LESS;
        slow = 0;
        fine = 0;
        return true;
      }
      if (fine > waits && quality < 1) {
        quality = Math.min(1, quality / LESS);
        slow = 0;
        fine = 0;
        raised = 0;
        return true;
      }
      return false;
    },
  };
}
