import seedrandom from "seedrandom";

import { clamp, mix, smooth } from "./math";

/** Metres across and along the lane that have a height of their own; along, it repeats. */
export const SPAN = [15, 128] as const;
/** Where that begins, metres along the lane: the seam lies where nobody looks. */
export const BEGINS = -67;
/** Metres between two numbers of the coarse shape. */
const CELL = 0.1;
const WIDE = Math.round(SPAN[0] / CELL);
const LONG = Math.round(SPAN[1] / CELL);
/** From the middle of the ruts to the middle of each wheel. */
export const WHEEL = 0.8;
/** The way of the wheels along the lane: metres, turns in the whole length, begin. The shader has the same. */
export const WANDER = [
  [0.1, 5, 1.1],
  [0.07, 11, 4.2],
  [0.025, 27, 2.3],
] as const;

/** A place where the bank is lower: trodden down, or open for a car. */
export interface Gap {
  along: number;
  side: 1 | -1;
  /** Half its width, metres. */
  wide: number;
  /** What is left of the bank there, 0 to 1. */
  left: number;
}

/** One lump of ploughed snow: across, along, radius, turn, how flat, how sunk, how dirty, a number of its own. */
export const LUMP = 8;

export interface Relief {
  /** The coarse shape, row by row across the lane. */
  heights: Float32Array;
  wide: number;
  long: number;
  lumps: Float32Array;
  /** Height of the snow, metres across (to the right) and along the lane. */
  at: (across: number, along: number) => number;
}

/** Smooth numbers along the lane, 0 to 1, that repeat with it. */
function strip(random: () => number, metres: number) {
  const count = Math.max(4, Math.round(SPAN[1] / metres));
  const knots = Array.from({ length: count }, () => random());
  return (along: number) => {
    const at = (((((along - BEGINS) / SPAN[1]) % 1) + 1) % 1) * count;
    const k = Math.floor(at);
    const t = at - k;
    const [a, b, c, d] = [-1, 0, 1, 2].map(
      (o) => knots[(k + o + count) % count],
    );
    // Smooth in its slope too.
    return (
      (a * (1 - t) ** 3 +
        b * (3 * t ** 3 - 6 * t ** 2 + 4) +
        c * (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) +
        d * t ** 3) /
      6
    );
  };
}
/** The middle of a strip is where most of it is: this uses the whole range. */
const spread = (value: number) => smooth(0.22, 0.78, value);

const wander = (along: number) =>
  WANDER.reduce(
    (sum, [much, turns, begin]) =>
      sum +
      much *
        Math.sin(((along - BEGINS) / SPAN[1]) * turns * 2 * Math.PI + begin),
    0,
  );

/** The bank on one side: where its crest is, how high, how steep inside, how wide its top and its back. */
function bankOf(
  random: () => number,
  side: 1 | -1,
  gaps: readonly Gap[],
  low: (along: number) => number,
) {
  const [loads, bites, way, nibbled, face, top, back, second] = [
    6.5, 1.5, 3.4, 0.8, 2.3, 2.9, 4.1, 5.3,
  ].map((metres) => strip(random, metres));
  return (along: number) => {
    const open = gaps
      .filter((gap) => gap.side === side)
      .reduce((least, gap) => {
        const off = Math.abs(
          ((along - gap.along + SPAN[1] * 1.5) % SPAN[1]) - SPAN[1] / 2,
        );
        return Math.min(
          least,
          mix(gap.left, 1, smooth(gap.wide * 0.55, gap.wide * 1.5, off)),
        );
      }, 1);
    return {
      high:
        (0.4 + 0.36 * spread(loads(along)) + 0.3 * (bites(along) - 0.5)) *
        open *
        low(along),
      crest:
        2.24 +
        0.34 * (way(along) - 0.5) +
        0.2 * (nibbled(along) - 0.5) +
        0.16 * (1 - open),
      face: 0.13 + 0.3 * spread(face(along)) + 0.5 * (1 - open),
      top: 0.05 + 0.3 * spread(top(along)),
      back: 0.45 + 0.6 * spread(back(along)),
      second:
        0.5 *
        Math.max(0, second(along) - 0.42) *
        spread(bites(along + 9)) *
        open,
    };
  };
}

/** The lane begins again after its length: towards the end everything becomes what it is at the beginning. */
const onward = (value: (along: number) => number) => (along: number) => {
  const share = smooth(BEGINS + SPAN[1] - 9, BEGINS + SPAN[1], along);
  return share === 0
    ? value(along)
    : mix(value(along), value(along - SPAN[1]), share);
};

/**
 * The snow on the lane and beside it, ploughed more than once: a road with two
 * ruts, a bank on both sides that was cut on the inside and thrown out on the
 * other, and a drift along the fence. Everything finer is made in ground.ts.
 */
export function shape(
  gaps: readonly Gap[],
  /** What is left of the bank here, so that its shadow stays away from others. */
  low: (along: number, side: 1 | -1) => number,
  /** How high the wind heaps the snow at the fence on the left. */
  drift: (along: number) => number,
): Relief {
  const random = seedrandom("lane");
  const [left, right] = ([-1, 1] as const).map((side) =>
    bankOf(
      random,
      side,
      gaps,
      onward((along) => low(along, side)),
    ),
  );
  const drifted = onward(drift);
  const [heap, lee, sag] = [7.5, 3.1, 4.6].map((metres) =>
    strip(random, metres),
  );
  const heights = new Float32Array(WIDE * LONG);
  for (let row = 0; row < LONG; row++) {
    const along = BEGINS + (row + 0.5) * CELL;
    const banks = [left(along), right(along)];
    const rut = wander(along);
    const pile = drifted(along) * (0.09 + 0.24 * spread(heap(along)));
    const from = 5.35 + 0.5 * (lee(along) - 0.5);
    for (let column = 0; column < WIDE; column++) {
      const across = (column + 0.5) * CELL - SPAN[0] / 2;
      const away = Math.abs(across);
      const { high, crest, face, top, back, second } =
        banks[across > 0 ? 1 : 0];
      const inside = smooth(crest - face, crest, away);
      const over = Math.max(0, away - crest - top);
      let z = high * inside * Math.exp(-((over / back) ** 1.7));
      z += second * Math.exp(-(((away - crest - 1.15) / 0.34) ** 2));
      // The road: worn down between the banks, higher in the middle.
      const road = 1 - smooth(crest - face - 0.25, crest - face * 0.5, away);
      const wheel = Math.abs(Math.abs(across - rut) - WHEEL);
      z +=
        road *
        (-0.055 +
          0.028 * Math.exp(-(((across - rut) / 0.36) ** 2)) +
          0.02 * (sag(along) - 0.5));
      z -= road * 0.045 * Math.exp(-((wheel / 0.19) ** 4));
      // Wind heaps snow behind the fence: gentle on one side, steep on the other.
      if (across < 0) {
        const behind = away - from;
        z +=
          pile *
          (behind < 0
            ? Math.exp(-((behind / 0.95) ** 2))
            : Math.exp(-((behind / 0.5) ** 2)));
      }
      heights[row * WIDE + column] = z * (1 - smooth(6.7, 7.4, away));
    }
  }

  const at = (across: number, along: number) => {
    const u = (across + SPAN[0] / 2) / CELL - 0.5;
    if (u < 0 || u > WIDE - 1) {
      return 0;
    }
    const v = (((((along - BEGINS) / SPAN[1]) % 1) + 1) % 1) * LONG - 0.5;
    const [c, r] = [Math.min(WIDE - 2, Math.floor(u)), Math.floor(v)];
    const [s, t] = [u - c, v - r];
    const [r0, r1] = [((r + LONG) % LONG) * WIDE, ((r + 1) % LONG) * WIDE];
    return mix(
      mix(heights[r0 + c], heights[r0 + c + 1], s),
      mix(heights[r1 + c], heights[r1 + c + 1], s),
      t,
    );
  };

  return {
    heights,
    wide: WIDE,
    long: LONG,
    lumps: throwLumps([left, right]),
    at,
  };
}

/** The wind keeps a hollow round whatever stands in the snow, and heaps a little beside it. */
export function dent(
  relief: Relief,
  places: readonly (readonly [number, number])[],
  much = 1,
): void {
  const { heights } = relief;
  const reach = Math.ceil(0.9 / CELL);
  for (const [across, along] of places) {
    if (along < BEGINS || along > BEGINS + SPAN[1]) {
      continue;
    }
    const column = Math.floor((across + SPAN[0] / 2) / CELL);
    const row = Math.floor((along - BEGINS) / CELL);
    for (let r = row - reach; r <= row + reach; r++) {
      for (
        let c = Math.max(0, column - reach);
        c <= Math.min(WIDE - 1, column + reach);
        c++
      ) {
        const u = (c + 0.5) * CELL - SPAN[0] / 2 - across;
        const v = BEGINS + (r + 0.5) * CELL - along;
        const off = Math.hypot(u, v);
        heights[((r + LONG) % LONG) * WIDE + c] +=
          // The heap lies on the side away from the wind.
          much *
          (0.055 *
            Math.exp(-(((u - 0.32) / 0.26) ** 2) - ((v + 0.1) / 0.24) ** 2) -
            0.1 * Math.exp(-((off / 0.19) ** 2)) +
            0.025 * Math.exp(-(((off - 0.36) / 0.13) ** 2)));
      }
    }
  }
}

type Bank = ReturnType<typeof bankOf>;

/** What the plough broke up: slabs on the crest, lumps behind it, crumbs at its foot and on the road. */
function throwLumps(banks: readonly Bank[]): Float32Array {
  const random = seedrandom("lumps");
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random() * 0.9999)) *
    Math.cos(2 * Math.PI * random());
  const lumps: number[] = [];
  let broken = 1;
  /** Whether one falls here, at so many a metre. */
  const chance = (each: number) => random() < each * 0.02 * broken;
  const fresh = strip(random, 5);
  const put = (
    across: number,
    along: number,
    radius: number,
    flat: number,
    sunk: number,
    dirt: number,
  ) => {
    if (Math.abs(across) < SPAN[0] / 2 - 0.5) {
      lumps.push(
        across,
        along,
        radius,
        random() * 7,
        flat,
        sunk,
        dirt,
        random(),
      );
    }
  };
  for (const [index, bank] of banks.entries()) {
    const side = index === 0 ? -1 : 1;
    for (let along = BEGINS; along < BEGINS + SPAN[1]; along += 0.02) {
      const { high, crest, face, top, back } = bank(along);
      const size = clamp(high / 0.6, 0.25, 1.15);
      broken = 0.35 + 1.1 * spread(fresh(along + index * 31));
      // Slabs that hang over the edge of the cut.
      if (chance(4)) {
        put(
          side * (crest + 0.02 + 0.06 * normal()),
          along,
          (0.11 + 0.2 * random() ** 1.5) * size,
          0.6 + 0.45 * random(),
          0.25,
          0.1 * random(),
        );
      }
      // On the top and down the back.
      if (chance(13)) {
        put(
          side * (crest + random() * (top + back * 0.9)),
          along,
          (0.04 + 0.16 * random() ** 2.2) * size,
          0.7 + 0.4 * random(),
          0.25,
          0,
        );
      }
      // At the foot of the cut, broken out of it.
      if (chance(10)) {
        put(
          side * (crest - face - 0.12 + 0.13 * normal()),
          along,
          0.022 + 0.11 * random() ** 2.6,
          0.75 + 0.3 * random(),
          0.2,
          0.35 * random(),
        );
      }
      // Thrown far out into the field.
      if (chance(6)) {
        put(
          side * (crest + top + 0.5 + Math.abs(normal()) * 0.85),
          along,
          0.016 + 0.05 * random() ** 3,
          0.7,
          0.3,
          0,
        );
      }
      // Fallen on the road, mostly where nobody drives.
      if (random() < 0.05) {
        const middle =
          random() < 0.5 ? 0.22 * normal() : side * (1.4 + 0.18 * normal());
        put(
          middle,
          along,
          0.014 + 0.032 * random() ** 2,
          0.7,
          0.3,
          0.5 * random(),
        );
      }
    }
  }
  return Float32Array.from(lumps);
}

/** The steepest slope that can be kept, each way. */
export const STEEP = 3;
/** The lowest sun that a spot may ask for is kept as a root, for small ones count most. */
export const HIGHEST = 1.6;

const f = (value: number) => value.toFixed(4);

/** Where a spot of the lane's pictures lies: metres across and along. */
export const SPOT = /* glsl */ `
const vec2 SPAN=vec2(${f(SPAN[0])},${f(SPAN[1])}); const float BEGINS=${f(BEGINS)};
vec2 metres(vec2 uv){ return vec2((uv.x-.5)*SPAN.x,BEGINS+uv.y*SPAN.y); }
vec2 mapOf(vec2 l){ return vec2(l.x/SPAN.x+.5,(l.y-BEGINS)/SPAN.y); }
float wander(float v){ float a=(v-BEGINS)/SPAN.y*6.2831853; return ${WANDER.map(([much, turns, begin]) => `${f(much)}*sin(a*${f(turns)}+${f(begin)})`).join("+")}; }`;

/** What a shader needs to stand on the relief of the lane; it needs PLACE too. */
export const RELIEF = /* glsl */ `
uniform sampler2D uZ;
${SPOT}
float heightAt(vec2 l, float lod){ return textureLod(uZ,mapOf(l),lod).r; }`;
