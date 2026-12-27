/**
 * The colour of the snow at the edge of the picture: Safari paints its bars
 * with the colour of the page, so they go from day to night with the film. The
 * same sums as in GROUND_FRAGMENT, FILM and EDGES, for flat snow in the light.
 */
import type { Light } from "./light";
import { clamp, mix, smooth } from "./math";

const SNOW = [0.905, 0.935, 0.962] as const;
const BY_DAY = 0.13;
const BY_NIGHT = [0.62, 0.54, 0.4] as const;

export function tintOf({
  light,
  source,
  sky,
  night,
}: Pick<Light, "light" | "source" | "sky" | "night">): [
  number,
  number,
  number,
] {
  const up = Math.max(light[2], 0) * (1 - 0.45 * night);
  const lit = SNOW.map((share, k) => share * (source[k] * up + sky[k]));
  const grey = lit[0] * 0.27 + lit[1] * 0.67 + lit[2] * 0.06;
  const pale = 0.34 * smooth(0.9, 4.5, grey);
  const far = mix(0.95, 0.74, night);
  const seen = lit.map((value, k) => {
    const x = 0.955 * (1 - Math.exp(-1.32 * mix(value, grey, pale)));
    const film = clamp(mix(x, x * x * (3 - 2 * x), 0.3)) ** (1 / 2.2);
    const edge = mix(BY_DAY, BY_NIGHT[k], night) * far * far;
    return Math.round(255 * film * (1 - edge * mix(far, 1, night * 0.3)));
  });
  return [seen[0], seen[1], seen[2]];
}
