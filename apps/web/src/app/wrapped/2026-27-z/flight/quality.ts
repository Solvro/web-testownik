const WINDOW = 40;
/** A 60 Hz frame with some room for noise. */
const GOOD_MS = 18.5;
const BAD_MS = 22;
const SCALES = [0.75, 1, 1.25, 1.5, 2] as const;

interface Screen {
  width: number;
  height: number;
  pixelRatio: number;
  /** Phones and tablets: small screens in front of small GPUs. */
  touch: boolean;
}

/** The highest useful scale: never sharper than the screen or the budget. */
export function maxScale(screen: Screen): number {
  const pixels = screen.touch ? 1_400_000 : 2_800_000;
  return Math.min(
    screen.touch ? 1.5 : 2,
    screen.pixelRatio,
    Math.sqrt(pixels / (screen.width * screen.height)),
  );
}

/**
 * Picks the render scale from measured frames. Starts low and steps up; steps
 * down only when most of a window was slow, so one hitch changes nothing. A
 * scale that proved too slow is not tried again.
 */
export class Quality {
  private level: number;
  private ceiling = SCALES.length - 1;
  private frames: number[] = [];
  private bad = 0;

  constructor(private limit: number) {
    this.level = limit <= 1 ? 0 : 1;
  }

  get scale(): number {
    return Math.min(SCALES[this.level], this.limit);
  }

  /** As sharp as this screen allows, and that was never too slow. */
  get isHighest(): boolean {
    return SCALES[this.level] >= this.limit;
  }

  setLimit(limit: number): void {
    this.limit = limit;
  }

  /**
   * Takes the longest wait between two turns of the screen since the last
   * picture, so that a fast screen of which some turns are skipped counts as
   * fast. Returns true when the scale changed.
   */
  frame(milliseconds: number): boolean {
    this.frames.push(milliseconds);
    if (this.frames.length < WINDOW) {
      return false;
    }
    const sorted = this.frames.toSorted((a, b) => a - b);
    this.frames = [];
    const typical = sorted[Math.floor(WINDOW * 0.7)];
    if (typical > BAD_MS) {
      this.bad++;
      if (this.bad >= 2 && this.level > 0) {
        this.bad = 0;
        this.level--;
        this.ceiling = this.level;
        return true;
      }
      return false;
    }
    this.bad = 0;
    if (
      typical < GOOD_MS &&
      this.level < this.ceiling &&
      SCALES[this.level] < this.limit
    ) {
      this.level++;
      return true;
    }
    return false;
  }
}
