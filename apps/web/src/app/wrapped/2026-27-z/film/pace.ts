import { clamp } from "./math";

/** So many seconds at so many steps a second. */
export type Piece = readonly [seconds: number, cadence: number];

const SAMPLES = 60;

/**
 * Steps since the beginning when somebody walks these pieces one after the
 * other. No speed ever jumps: one goes over into the next within about `soft`
 * seconds. Before the first piece and after the last one it goes on as there.
 */
export function pace(
  pieces: readonly Piece[],
  soft = 0.5,
): (time: number) => number {
  const whole = pieces.reduce((sum, [seconds]) => sum + seconds, 0);
  const margin = Math.ceil(soft * 2 * SAMPLES);
  const count = Math.ceil(whole * SAMPLES) + 2 * margin + 1;
  let speeds = new Float64Array(count);
  let piece = 0;
  let ends = pieces[0][0];
  for (let k = 0; k < count; k++) {
    while (piece < pieces.length - 1 && (k - margin) / SAMPLES >= ends) {
      piece++;
      ends += pieces[piece][0];
    }
    speeds[k] = pieces[piece][1];
  }
  const reach = Math.max(1, Math.round((soft * SAMPLES) / 4));
  for (let round = 0; round < 3; round++) {
    const softer = new Float64Array(count);
    let sum = 0;
    for (let k = -reach; k <= reach; k++) {
      sum += speeds[clamp(k, 0, count - 1)];
    }
    for (let k = 0; k < count; k++) {
      softer[k] = sum / (2 * reach + 1);
      sum +=
        speeds[Math.min(count - 1, k + reach + 1)] -
        speeds[Math.max(0, k - reach)];
    }
    speeds = softer;
  }
  const gone = new Float64Array(count);
  for (let k = 1; k < count; k++) {
    gone[k] = gone[k - 1] + (speeds[k - 1] + speeds[k]) / 2 / SAMPLES;
  }
  const begun = gone[margin];
  return (time) => {
    const at = time * SAMPLES + margin;
    if (at <= 0) {
      return at * (speeds[0] / SAMPLES) - begun;
    }
    if (at >= count - 1) {
      return (
        gone[count - 1] -
        begun +
        ((at - count + 1) * speeds[count - 1]) / SAMPLES
      );
    }
    const low = Math.floor(at);
    return gone[low] + (gone[low + 1] - gone[low]) * (at - low) - begun;
  };
}

/** The first moment at which something that only grows has come so far. */
export function whenIs(
  value: (time: number) => number,
  wanted: number,
  from: number,
  to: number,
): number {
  let [low, high] = [from, to];
  for (let round = 0; round < 40; round++) {
    const half = (low + high) / 2;
    if (value(half) < wanted) {
      low = half;
    } else {
      high = half;
    }
  }
  return high;
}
