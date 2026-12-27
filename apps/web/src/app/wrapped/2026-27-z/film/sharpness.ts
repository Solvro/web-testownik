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

export function createSharpness() {
  let quality = 1;
  let slow = 0;
  let fine = 0;
  let waits = WAITS;
  let raised = Infinity;
  return {
    get quality() {
      return quality;
    },
    /** A picture that took so many milliseconds; whether the size has to change. */
    took: (ms: number, most: number): boolean => {
      if (ms >= 120) {
        // Something else kept it waiting.
        return false;
      }
      const late = ms > most;
      raised += ms;
      slow = Math.max(0, slow + (late ? 1 : -0.5));
      fine = late ? Math.max(0, fine - 250) : fine + ms;
      if (slow > LATE && quality > LEAST) {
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
