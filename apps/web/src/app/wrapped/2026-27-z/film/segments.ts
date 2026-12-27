/** Numbers of one piece: both ends, half its width, and three that are not used. */
export const PIECE = 8;

/**
 * Pieces of what is pressed into the snow, by a finger or by wheels. There can be any number of them:
 * whoever shows them only has to look at those after `settled` again.
 */
export interface Segments {
  readonly data: Float32Array;
  readonly count: number;
  /** So many of the first ones stay as they are until `clear`. */
  readonly settled: number;
  /** Another number after every change, and after every `clear`. */
  readonly version: number;
  readonly epoch: number;
  push: (x0: number, y0: number, x1: number, y1: number, half: number) => void;
  /** The same for a piece that the next one replaces. */
  pencil: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    half: number,
  ) => void;
  /** The pencilled piece stays. */
  settle: () => void;
  clear: () => void;
}

export function createSegments(): Segments {
  let data = new Float32Array(1024 * PIECE);
  let count = 0;
  let settled = 0;
  let version = 0;
  let epoch = 0;
  const put = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    half: number,
  ) => {
    if ((settled + 1) * PIECE > data.length) {
      const longer = new Float32Array(data.length * 2);
      longer.set(data);
      data = longer;
    }
    data.set([x0, y0, x1, y1, half, 0, 0, 0], settled * PIECE);
    count = settled + 1;
    version++;
  };
  return {
    get data() {
      return data;
    },
    get count() {
      return count;
    },
    get settled() {
      return settled;
    },
    get version() {
      return version;
    },
    get epoch() {
      return epoch;
    },
    push: (x0, y0, x1, y1, half) => {
      put(x0, y0, x1, y1, half);
      settled = count;
    },
    pencil: put,
    settle: () => {
      settled = count;
    },
    clear: () => {
      count = 0;
      settled = 0;
      version++;
      epoch++;
    },
  };
}
