import type { Semester } from "../story/semester";
import { GLYPHS } from "./glyphs";
import type { Point } from "./lines";

/** One glyph on the field, in metres. Every stroke is reached from the foot. */
export interface PlacedGlyph {
  strokes: { points: Point[]; via: Point[] | null }[];
  foot: Point;
  /** One way through all strokes. */
  once: Point[];
}

export interface Layout {
  /** Height of a digit. */
  size: number;
  glyphs: PlacedGlyph[];
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const GAP = 0.3;

/** "47" and "h", "38" and "min"; without a measured time the answers alone. */
export function wordsOf({ minutes, answers }: Semester): [string, string] {
  if (minutes <= 0) {
    return [answers.toString(), ""];
  }
  return minutes >= 60
    ? [Math.floor(minutes / 60).toString(), "h"]
    : [minutes.toString(), "min"];
}

/** Total length of all strokes for digits one metre high, and their width. */
function measure(words: [string, string]): {
  names: string[];
  places: number[];
  width: number;
} {
  const names: string[] = [];
  const places: number[] = [];
  let x = 0;
  for (const [index, word] of words.entries()) {
    if (index === 1 && word !== "") {
      x += 0.14;
    }
    for (const name of word) {
      names.push(name);
      places.push(x);
      x += GLYPHS[name].width + (index === 1 ? GAP * 0.85 : GAP);
    }
  }
  const last = names.length - 1;
  return { names, places, width: places[last] + GLYPHS[names[last]].width };
}

/**
 * Where every stroke lies, centred on 0, 0. Nobody walks a perfect digit: each
 * is a little turned and stretched, and its lines meander.
 */
export function layOut(
  words: [string, string],
  size: number,
  random: () => number,
): Layout {
  const { names, places, width } = measure(words);
  const waves = Array.from({ length: 5 }, (_, index) => ({
    kx: (random() * 2 - 1) * (3 + index * 1.7),
    ky: (random() * 2 - 1) * (3 + index * 1.7),
    phase: random() * 7,
    x: ((random() * 2 - 1) * 0.02) / (1 + index * 0.35),
    y: ((random() * 2 - 1) * 0.02) / (1 + index * 0.35),
  }));
  const glyphs = names.map((name, index): PlacedGlyph => {
    const glyph = GLYPHS[name];
    const turn = (random() * 2 - 1) * 0.05;
    const grow = 1 + (random() * 2 - 1) * 0.07;
    const rise = (random() * 2 - 1) * 0.035;
    const place = ([px, py]: Point): Point => {
      const lx = (px - glyph.width / 2) * grow;
      const ly = (py - 0.5) * grow;
      const x =
        places[index] +
        glyph.width / 2 +
        lx * Math.cos(turn) -
        ly * Math.sin(turn);
      const y = lx * Math.sin(turn) + ly * Math.cos(turn) + rise;
      let [dx, dy] = [0, 0];
      for (const wave of waves) {
        const swing = Math.sin(x * wave.kx + y * wave.ky + wave.phase);
        dx += wave.x * swing;
        dy += wave.y * swing;
      }
      return [(x + dx - width / 2) * size, (y + dy) * size];
    };
    const strokes = glyph.strokes.map(({ points, via }) => ({
      points: refine(points).map((point) => place(point)),
      via: via === undefined ? null : refine(via).map((point) => place(point)),
    }));
    return {
      strokes,
      foot: strokes[0].via?.[0] ?? strokes[0].points[0],
      once: refine(glyph.once).map((point) => place(point)),
    };
  });

  const all = glyphs.flatMap(({ strokes }) =>
    strokes.flatMap(({ points }) => points),
  );
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  return {
    size,
    glyphs,
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.max(...ys),
    bottom: Math.min(...ys),
  };
}

/** More points on long straight lines, so that they can meander. */
function refine(points: readonly Point[]): Point[] {
  const all: Point[] = [points[0]];
  for (let index = 1; index < points.length; index++) {
    const [ax, ay] = points[index - 1];
    const [bx, by] = points[index];
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.08));
    for (let part = 1; part <= parts; part++) {
      const share = part / parts;
      all.push([ax + (bx - ax) * share, ay + (by - ay) * share]);
    }
  }
  return all;
}
