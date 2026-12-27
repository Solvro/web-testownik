/**
 * From far above, the houses of the village are the mark of Testownik: three
 * cards, one before the other, and ours is the dot on the first. The shapes are
 * those of src/assets/logo.svg. They lie on the ground as they have to lie for
 * the slanting camera to see them in their true proportions.
 */
import type { Point } from "./lines";
import { clamp } from "./math";

/** The paths of logo.svg: the first card, and what is seen of the other two. */
const CARDS = [
  "M79.7611 40.6572 L5.46008 40.6572 C2.45241 40.6572 0 43.096 0 46.1126 L0 94.5292 C0 97.5342 2.44084 99.9846 5.46008 99.9846 L79.7611 99.9846 C82.7688 99.9846 85.2212 97.5458 85.2212 94.5292 L85.2212 46.1126 C85.2212 43.1075 82.7804 40.6572 79.7611 40.6572",
  "M88.9229 92.1713 L102.423 45.6734 C103.267 42.7839 101.59 39.7557 98.6978 38.912 L27.3466 18.2231 C24.4546 17.3794 21.4238 19.0553 20.5793 21.9448 L16.2529 36.8662 L83.4744 36.8662 C86.4821 36.8662 88.9345 39.3049 88.9345 42.3216 L88.9345 92.1829",
  "M117.45 39.3627 L53.9647 0.793576 C51.385 -0.766757 48.0419 0.0423047 46.4686 2.61974 L37.7695 16.9055 L103.371 35.9184 C106.263 36.7621 107.941 39.7903 107.096 42.6798 L93.7122 88.7732 C93.851 88.5999 93.9898 88.4265 94.094 88.23 L119.277 46.8523 C120.839 44.2749 120.029 40.9346 117.45 39.3627",
];
/** How far the rows of each card are turned in the mark, radians downwards to the right. */
export const TURNS = [
  0,
  Math.atan2(20.6889, 71.3512),
  Math.atan2(38.5691, 63.4853),
] as const;
/** The dot in the mark: across; it lies a little lower here, so that the number has its place below. */
const DOT = 77.8987;
/** The middle of our yard, metres to the right of the house and along the lane. */
export const YARD_MIDDLE: Point = [4.7, -1];
/** Where the first card ends below, metres along the lane from our house. */
export const EDGE = -19;

/** Metres of a unit of the mark, in its middle. */
const SCALE = 2.8;
/** The camera from which all is true: how steeply it looks down, how large a unit is there and how high above the middle of the picture the mark lies. */
const [DOWN, UNIT, ABOVE] = [(68 * Math.PI) / 180, 0.0036, 0.25];
const [cos, sin] = [Math.cos(DOWN), Math.sin(DOWN)];
const HIGH = (SCALE / UNIT) * (sin - ABOVE * cos);

const rayOf = (v: number) => {
  const up = ABOVE - (v - 50) * UNIT;
  const reach = HIGH / (sin - up * cos);
  return { reach, along: (cos + up * sin) * reach };
};
const shift = {
  along: EDGE - rayOf(99.9846).along,
  across: YARD_MIDDLE[0] - (DOT - 60.5) * UNIT * rayOf(94.8).reach,
};

/** A place of the mark on the ground: to the right of our house, along the lane from it. */
export function groundOf([u, v]: Point): Point {
  const { reach, along } = rayOf(v);
  return [(u - 60.5) * UNIT * reach + shift.across, along + shift.along];
}

/** And back. */
export function markOf([across, along]: Point): Point {
  const far = along - shift.along;
  // (cos + up sin) / (sin - up cos) is how far the ray goes for its height.
  const share = far / HIGH;
  const up = (share * sin - cos) / (sin + share * cos);
  const v = 50 - (up - ABOVE) / UNIT;
  return [(across - shift.across) / (UNIT * rayOf(v).reach) + 60.5, v];
}

/** A path as a closed line of dots. */
function dotsOf(path: string): Point[] {
  const dots: Point[] = [];
  for (const part of path.split(/(?=[MLC])/)) {
    const numbers = part.slice(1).trim().split(/\s+/).map(Number);
    if (part.startsWith("C")) {
      const [x0, y0] = dots.at(-1) ?? [0, 0];
      const [x1, y1, x2, y2, x3, y3] = numbers;
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        const [a, b, c, d] = [
          (1 - t) ** 3,
          3 * t * (1 - t) ** 2,
          3 * t * t * (1 - t),
          t ** 3,
        ];
        dots.push([
          a * x0 + b * x1 + c * x2 + d * x3,
          a * y0 + b * y1 + c * y2 + d * y3,
        ]);
      }
    } else {
      dots.push([numbers[0], numbers[1]]);
    }
  }
  return dots;
}

/** The three shapes, in units of the mark. */
export const SHAPES = CARDS.map((path) => dotsOf(path));

/** The sides of each card, one after another: start, direction and one over its length squared; and the box round them. */
const SIDES = SHAPES.map((shape) =>
  Float64Array.from(
    shape.flatMap(([x, y], k) => {
      const [x0, y0] = shape.at(k - 1) ?? [0, 0];
      const [dx, dy] = [x - x0, y - y0];
      return [x0, y0, dx, dy, 1 / (dx * dx + dy * dy || 1)];
    }),
  ),
);
const BOXES = SHAPES.map((shape) =>
  [0, 1].flatMap((k) => [
    Math.min(...shape.map((dot) => dot[k])),
    Math.max(...shape.map((dot) => dot[k])),
  ]),
);

/** How far inside a card a place of the mark lies, in its units; below 0 it is outside. */
export function deepOn(card: number, [u, v]: Point): number {
  const [left, right, top, low] = BOXES[card];
  const out = Math.max(left - u, u - right, top - v, v - low);
  if (out > 1) {
    return -out;
  }
  const sides = SIDES[card];
  let inside = false;
  let least = Infinity;
  for (let k = 0; k < sides.length; k += 5) {
    const [x, y, dx, dy] = [
      u - sides[k],
      v - sides[k + 1],
      sides[k + 2],
      sides[k + 3],
    ];
    if (y < 0 !== dy - y > 0 && x * Math.abs(dy) < dx * y * Math.sign(dy)) {
      inside = !inside;
    }
    const share = clamp((x * dx + y * dy) * sides[k + 4]);
    least = Math.min(least, (x - dx * share) ** 2 + (y - dy * share) ** 2);
  }
  return Math.sqrt(least) * (inside ? 1 : -1);
}

/** Whether a place of the mark lies on a card, or not further outside than `more`. */
export const onCard = (card: number, at: Point, more = 0): boolean =>
  deepOn(card, at) >= -more;

/** The snowy streets between the cards. */
export const GAPS: readonly (readonly Point[])[] = [
  [
    [15.4, 38.75],
    [83.6, 38.75],
    [86, 40],
    [87.05, 42.4],
    [87.05, 99],
  ],
  [
    [28.9, 16.5],
    [99.4, 36.95],
    [103, 39.2],
    [104.9, 42.4],
    [104.6, 45.4],
    [91.3, 90.6],
  ],
];
