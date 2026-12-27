/**
 * What stands in the village, built from a few faces each: seven kinds of
 * house, a shed, a spruce, a hedge and a parked car, all under snow. Metres;
 * the front looks towards -y.
 */
import seedrandom from "seedrandom";

import { clamp, mix, smooth } from "./math";

/** Numbers of a corner: x, y, z, what it is, the direction it faces, a number of its own. */
export const CORNER = 8;
/** What a face is made of; the shader has the same numbers. */
const STUFF = {
  wall: 0,
  snow: 1,
  glass: 2,
  wood: 3,
  stone: 4,
  brick: 5,
  white: 6,
  tiles: 7,
  needles: 8,
  paint: 9,
  door: 10,
} as const;
type Stuff = keyof typeof STUFF;
type Spot = readonly [number, number, number];

export interface Home {
  corners: Float32Array;
  /** Half its length and its depth on the ground, metres. */
  half: readonly [number, number];
  /** Where smoke comes out, if it has a chimney. */
  smoke: Spot | null;
}

/** Smooth numbers 0 to 1 on a plane. */
function uneven(seed: string) {
  const random = seedrandom(seed);
  const dots = Float32Array.from({ length: 1024 }, () => random());
  const at = (x: number, y: number) => dots[((y & 31) << 5) + (x & 31)];
  return (x: number, y: number) => {
    const [column, row] = [Math.floor(x), Math.floor(y)];
    const [s, t] = [smooth(0, 1, x - column), smooth(0, 1, y - row)];
    return mix(
      mix(at(column, row), at(column + 1, row), s),
      mix(at(column, row + 1), at(column + 1, row + 1), s),
      t,
    );
  };
}

/** The direction that a face looks to. */
const facing = (a: Spot, b: Spot, c: Spot): Spot => {
  const [u, v] = [b, c].map((to) => to.map((value, k) => value - a[k]));
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const long = Math.hypot(...n) || 1;
  return [n[0] / long, n[1] / long, n[2] / long];
};

function builder(seed: string, fine: boolean) {
  const out: number[] = [];
  const noise = uneven(seed);
  let panes = 0;
  const corner = (at: Spot, stuff: Stuff, normal: Spot, own: number) => {
    out.push(...at, STUFF[stuff], ...normal, own);
  };
  /** A flat face with its corners counter-clockwise; `own` for all or for each. */
  const face = (
    spots: readonly Spot[],
    stuff: Stuff,
    own: number | readonly number[] = 1,
  ) => {
    const normal = facing(spots[0], spots[1], spots[2]);
    const of = (k: number) => (typeof own === "number" ? own : own[k]);
    for (let k = 1; k < spots.length - 1; k++) {
      for (const index of [0, k, k + 1]) {
        corner(spots[index], stuff, normal, of(index));
      }
    }
  };
  const box = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    stuff: Stuff,
    own = 1,
    top: Stuff = stuff,
  ) => {
    face(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      stuff,
      own,
    );
    face(
      [
        [x1, y1, z0],
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
      ],
      stuff,
      own,
    );
    face(
      [
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, y0, z1],
      ],
      stuff,
      own,
    );
    face(
      [
        [x0, y1, z0],
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
      ],
      stuff,
      own,
    );
    face(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      top,
      1,
    );
  };
  /** Four walls up to a height, darker at the foot and under the eaves; `gable` is the height of the roof at a place. */
  const walls = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    high: number,
    gable: ((x: number, y: number) => number) | null,
    stuff: Stuff = "wall",
  ) => {
    const sides: [Spot, Spot][] = [
      [
        [x0, y0, 0],
        [x1, y0, 0],
      ],
      [
        [x1, y0, 0],
        [x1, y1, 0],
      ],
      [
        [x1, y1, 0],
        [x0, y1, 0],
      ],
      [
        [x0, y1, 0],
        [x0, y0, 0],
      ],
    ];
    for (const [[ax, ay], [bx, by]] of sides) {
      const foot = 0.42;
      const [ox, oy] = [Math.sign(by - ay) * 0.04, -Math.sign(bx - ax) * 0.04];
      face(
        [
          [ax + ox, ay + oy, 0],
          [bx + ox, by + oy, 0],
          [bx + ox, by + oy, foot],
          [ax + ox, ay + oy, foot],
        ],
        "stone",
        [0.6, 0.6, 0.95, 0.95],
      );
      const under = high - 0.7;
      face(
        [
          [ax, ay, foot],
          [bx, by, foot],
          [bx, by, under],
          [ax, ay, under],
        ],
        stuff,
        [0.82, 0.82, 1, 1],
      );
      face(
        [
          [ax, ay, under],
          [bx, by, under],
          [bx, by, high],
          [ax, ay, high],
        ],
        stuff,
        [1, 1, 0.62, 0.62],
      );
      if (gable !== null) {
        const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
        const top = gable(mx, my);
        if (top > high + 0.3) {
          face(
            [
              [ax, ay, high],
              [bx, by, high],
              [mx, my, top - 0.12],
            ],
            stuff,
            [0.72, 0.72, 0.66],
          );
        }
      }
    }
  };
  /**
   * A roof over a rectangle: its boards, and a blanket of snow on top that is
   * round at the edges, sags over the eaves and is thin round the chimney.
   */
  const roof = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    shape: (x: number, y: number) => number,
    deep = 0.26,
    warm: Spot | null = null,
    dots: readonly [number, number] = [14, 12],
  ) => {
    const [nx, ny] = fine
      ? dots
      : dots.map((many) => Math.max(4, 2 * Math.round(many / 5)));
    const at = (column: number, row: number): Spot => {
      // Closer dots at the edges, where it bends.
      const [s, t] = [column / nx, row / ny].map(
        (v) => v + 0.035 * Math.sin(v * 2 * Math.PI) * -1,
      );
      const [x, y] = [mix(x0, x1, s), mix(y0, y1, t)];
      const edge = Math.min(x - x0, x1 - x, y - y0, y1 - y);
      const round = 1 - (1 - clamp(edge / 0.34)) ** 2.4;
      const melted =
        warm === null
          ? 1
          : smooth(0.25, 1.1, Math.hypot(x - warm[0], y - warm[1]));
      const lie =
        deep *
        (0.42 + 0.58 * round) *
        (0.72 + 0.56 * noise(x * 0.55 + 7, y * 0.55)) *
        (0.25 + 0.75 * melted);
      const sag = 0.05 * (1 - clamp(edge / 0.3));
      return [x, y, shape(x, y) + lie - sag];
    };
    const spots = Array.from({ length: ny + 1 }, (_, row) =>
      Array.from({ length: nx + 1 }, (_empty, column) => at(column, row)),
    );
    const normalAt = (column: number, row: number): Spot => {
      const [west, east] = [
        spots[row][Math.max(0, column - 1)],
        spots[row][Math.min(nx, column + 1)],
      ];
      const [south, north] = [
        spots[Math.max(0, row - 1)][column],
        spots[Math.min(ny, row + 1)][column],
      ];
      const [gx, gy] = [
        (east[2] - west[2]) / (east[0] - west[0]),
        (north[2] - south[2]) / (north[1] - south[1]),
      ];
      const long = Math.hypot(gx, gy, 1);
      return [-gx / long, -gy / long, 1 / long];
    };
    for (let row = 0; row < ny; row++) {
      for (let column = 0; column < nx; column++) {
        for (const [a, b] of [
          [column, row],
          [column + 1, row],
          [column + 1, row + 1],
          [column, row],
          [column + 1, row + 1],
          [column, row + 1],
        ]) {
          corner(spots[b][a], "snow", normalAt(a, b), 1);
        }
      }
    }
    // Its cut edge, and the boards under it.
    const rim: [number, number, Spot][] = [
      ...Array.from(
        { length: nx + 1 },
        (_, column) => [column, 0, [0, -1, 0.25]] as [number, number, Spot],
      ),
      ...Array.from(
        { length: ny + 1 },
        (_, row) => [nx, row, [1, 0, 0.25]] as [number, number, Spot],
      ),
      ...Array.from(
        { length: nx + 1 },
        (_, column) =>
          [nx - column, ny, [0, 1, 0.25]] as [number, number, Spot],
      ),
      ...Array.from(
        { length: ny + 1 },
        (_, row) => [0, ny - row, [-1, 0, 0.25]] as [number, number, Spot],
      ),
    ];
    for (let k = 0; k < rim.length - 1; k++) {
      const [[column, row, normal], [nextColumn, nextRow]] = [
        rim[k],
        rim[k + 1],
      ];
      if (column !== nextColumn || row !== nextRow) {
        const [a, b] = [spots[row][column], spots[nextRow][nextColumn]];
        const [la, lb] = [shape(a[0], a[1]), shape(b[0], b[1])];
        const lying: Spot = [normal[0] * 0.97, normal[1] * 0.97, 0.24];
        for (const [p, z] of [
          [a, la],
          [b, lb],
          [b, b[2]],
          [a, la],
          [b, b[2]],
          [a, a[2]],
        ] as [Spot, number][]) {
          corner([p[0], p[1], z], "snow", lying, 0.92);
        }
        face(
          [
            [a[0], a[1], la - 0.2],
            [b[0], b[1], lb - 0.2],
            [b[0], b[1], lb + 0.01],
            [a[0], a[1], la + 0.01],
          ],
          "wood",
          0.75,
        );
      }
    }
    // Dark from below.
    face(
      [
        [x0, y1, shape(x0, y1) - 0.2],
        [x1, y1, shape(x1, y1) - 0.2],
        [x1, y0, shape(x1, y0) - 0.2],
        [x0, y0, shape(x0, y0) - 0.2],
      ],
      "wood",
      0.4,
    );
  };
  /** A window in the wall that looks towards `side`: 0 front, 1 right, 2 back, 3 left; `at` along the wall seen from outside. */
  const pane = (
    side: number,
    wall: number,
    at: number,
    low: number,
    wide: number,
    high: number,
  ) => {
    const turn = (u: number, out_: number, z: number): Spot =>
      side === 0
        ? [u, -wall - out_, z]
        : side === 1
          ? [wall + out_, u, z]
          : side === 2
            ? [-u, wall + out_, z]
            : [-wall - out_, -u, z];
    const flat = (
      u0: number,
      u1: number,
      z0: number,
      z1: number,
      off: number,
      stuff: Stuff,
      own: number,
    ) => {
      face(
        [
          turn(u0, off, z0),
          turn(u1, off, z0),
          turn(u1, off, z1),
          turn(u0, off, z1),
        ],
        stuff,
        own,
      );
    };
    panes++;
    flat(
      at - wide / 2 - 0.09,
      at + wide / 2 + 0.09,
      low - 0.09,
      low + high + 0.09,
      0.03,
      "white",
      0.95,
    );
    const parts = fine ? (wide > 1.5 ? 3 : 2) : 1;
    for (let k = 0; k < parts; k++) {
      const [u0, u1] = [k, k + 1].map(
        (v) => at - wide / 2 + (v * wide) / parts,
      );
      flat(u0 + 0.035, u1 - 0.035, low, low + high, 0.05, "glass", panes);
    }
    if (!fine) {
      return;
    }
    // Snow lies on the sill.
    const [s0, s1] = [at - wide / 2 - 0.12, at + wide / 2 + 0.12];
    face(
      [
        turn(s0, 0.2, low - 0.12),
        turn(s1, 0.2, low - 0.12),
        turn(s1, 0.02, low),
        turn(s0, 0.02, low),
      ],
      "snow",
      0.95,
    );
    face(
      [
        turn(s0, 0.2, low - 0.17),
        turn(s1, 0.2, low - 0.17),
        turn(s1, 0.2, low - 0.12),
        turn(s0, 0.2, low - 0.12),
      ],
      "white",
      0.8,
    );
  };
  const chimney = (
    x: number,
    y: number,
    foot: number,
    top: number,
    thick = 0.32,
  ): Spot => {
    box(x - thick, x + thick, y - thick, y + thick, foot, top, "brick");
    box(
      x - thick - 0.06,
      x + thick + 0.06,
      y - thick - 0.06,
      y + thick + 0.06,
      top - 0.12,
      top,
      "stone",
    );
    box(
      x - thick * 0.5,
      x + thick * 0.5,
      y - thick * 0.5,
      y + thick * 0.5,
      top,
      top + 0.16,
      "wood",
      0.5,
    );
    // The warm side stays free of snow.
    box(
      x + thick * 0.55,
      x + thick + 0.04,
      y - thick,
      y + thick,
      top,
      top + 0.13,
      "snow",
    );
    return [x, y, top + 0.2];
  };
  const door = (
    side: number,
    wall: number,
    at: number,
    wide = 1,
    stuff: Stuff = "door",
  ) => {
    const [s, c] = side === 0 ? [1, 0] : [0, 1];
    const spot = (u: number, off: number, z: number): Spot =>
      s === 1 ? [u, -wall - off, z] : [wall + off, u * c, z];
    face(
      [
        spot(at - wide / 2 - 0.08, 0.03, 0.2),
        spot(at + wide / 2 + 0.08, 0.03, 0.2),
        spot(at + wide / 2 + 0.08, 0.03, 2.4),
        spot(at - wide / 2 - 0.08, 0.03, 2.4),
      ],
      "white",
      0.9,
    );
    face(
      [
        spot(at - wide / 2, 0.05, 0.2),
        spot(at + wide / 2, 0.05, 0.2),
        spot(at + wide / 2, 0.05, 2.3),
        spot(at - wide / 2, 0.05, 2.3),
      ],
      stuff,
      0.9,
    );
  };
  /** A small roof on two posts before a door in the front. */
  const porch = (at: number, wall: number, wide: number, out_: number) => {
    for (const side of [-1, 1]) {
      box(
        at + side * (wide / 2 - 0.12) - 0.06,
        at + side * (wide / 2 - 0.12) + 0.06,
        -wall - out_ + 0.1,
        -wall - out_ + 0.22,
        0,
        2.55,
        "wood",
      );
    }
    box(
      at - wide / 2 + 0.1,
      at + wide / 2 - 0.1,
      -wall - out_ + 0.1,
      -wall,
      0,
      0.2,
      "stone",
      0.9,
      "snow",
    );
    roof(
      at - wide / 2,
      at + wide / 2,
      -wall - out_,
      -wall + 0.1,
      (_, y) => 2.55 + (y + wall + out_) * 0.32,
      0.18,
      null,
      [5, 4],
    );
  };
  return {
    fine,
    out,
    face,
    box,
    walls,
    roof,
    pane,
    chimney,
    door,
    porch,
    corner,
    noise,
  };
}

/** Height of a roof with a ridge, softened a little; `hip` cuts its ends. */
const pitched = (
  along: "x" | "y",
  half: number,
  deep: number,
  eaves: number,
  ridge: number,
  cut = 0,
  from = 0,
) => {
  const falls = (ridge - eaves) / deep;
  return (x: number, y: number) => {
    const [u, v] = along === "x" ? [x, y] : [y, x];
    const plain = ridge - Math.abs(v) * falls;
    const end =
      cut === 0 ? Infinity : ridge - Math.max(0, Math.abs(u) - from) * cut;
    const [a, b] = [plain, end];
    return Number.isFinite(b) && half > 0 ? Math.min(a, b) : a;
  };
};

type Build = ReturnType<typeof builder>;
type Smoke = Spot | null;

/** Low, with its gable to the front, like the one beside the number. */
function cottage({ walls, roof, pane, chimney, door, porch }: Build): Smoke {
  const shape = pitched("y", 4.4, 3.7, 2.75, 5.9);
  walls(-3.7, 3.7, -4.4, 4.4, 2.75, shape);
  const top = chimney(0.9, 1.6, 4.6, 6.7);
  roof(-4.25, 4.25, -4.9, 4.9, shape, 0.27, top);
  pane(0, 4.4, -2.2, 0.95, 1.2, 1.25);
  pane(0, 4.4, 2.2, 0.95, 1.2, 1.25);
  pane(0, 4.4, 0, 3.45, 0.95, 1.05);
  door(0, 4.4, 0);
  porch(0, 4.4, 1.9, 1.35);
  for (const side of [1, 3]) {
    pane(side, 3.7, -2.3, 0.95, 1.2, 1.25);
    pane(side, 3.7, 1.7, 0.95, 1.2, 1.25);
  }
  pane(2, 4.4, -1.8, 0.95, 1.2, 1.25);
  pane(2, 4.4, 1.8, 0.95, 1.2, 1.25);
  return top;
}

/** The square house of the seventies: two floors under a nearly flat roof. */
const flat = (x: number, y: number) =>
  7.05 - 0.27 * Math.max(Math.abs(x), Math.abs(y));
function cube({ walls, roof, pane, chimney, door, box }: Build): Smoke {
  walls(-4.6, 4.6, -4.4, 4.4, 5.75, null);
  const top = chimney(-1.3, 0.8, 6.3, 7.9, 0.38);
  roof(-5.15, 5.15, -4.95, 4.95, flat, 0.3, top);
  for (const [side, wall] of [
    [0, 4.4],
    [1, 4.6],
    [2, 4.4],
    [3, 4.6],
  ] as const) {
    pane(side, wall, -2.5, 3.85, 1.5, 1.35);
    pane(side, wall, 2.3, 3.85, 1.2, 1.35);
    pane(side, wall, 2.3, 1.05, 1.5, 1.35);
    if (side !== 0) {
      pane(side, wall, -2.4, 1.05, 1.2, 1.35);
    }
  }
  door(0, 4.4, -2.4, 1.1);
  // The balcony over the door, with snow on it.
  box(-4, -0.9, -5.5, -4.4, 3.1, 3.28, "stone", 0.9, "snow");
  box(-4, -0.9, -5.5, -5.44, 3.28, 4.15, "white", 0.8, "snow");
  return top;
}

/** Steep, with a room under the roof and a dormer. */
function steep({ walls, roof, pane, chimney, door, box }: Build): Smoke {
  const shape = pitched("x", 4.9, 4, 3, 7.6);
  walls(-4.9, 4.9, -4, 4, 3, shape);
  const top = chimney(2.2, 0.7, 6, 8.3);
  roof(-5.4, 5.4, -4.6, 4.6, shape, 0.24, top, [14, 14]);
  box(-1.5, 1.5, -3.5, -0.8, 3.4, 5.5, "wall", 0.9);
  roof(
    -1.85,
    1.85,
    -3.95,
    -0.3,
    (x) => 6.25 - Math.abs(x) * 0.42,
    0.2,
    null,
    [8, 5],
  );
  pane(0, 3.5, 0, 4.05, 1.7, 1.15);
  pane(0, 4, -3, 0.95, 1.5, 1.35);
  pane(0, 4, 2.9, 0.95, 1.5, 1.35);
  door(0, 4, 0.1, 1.1);
  for (const side of [1, 3]) {
    pane(side, 4.9, -1.7, 0.95, 1.2, 1.3);
    pane(side, 4.9, 1.7, 0.95, 1.2, 1.3);
    pane(side, 4.9, 0, 3.9, 1.3, 1.25);
  }
  pane(2, 4, -2.6, 0.95, 1.5, 1.3);
  pane(2, 4, 1.9, 0.95, 1.5, 1.3);
  return top;
}

/** A house with a wing towards the front. */
function winged({ walls, roof, pane, chimney, door }: Build): Smoke {
  const shape = pitched("x", 5.2, 3.5, 2.9, 5.7);
  const wing = pitched("y", 3, 2.5, 2.9, 5.05);
  const across = (x: number, y: number) => wing(x - 2.5, y);
  walls(-5.2, 5.2, -1.7, 5.3, 2.9, (x, y) => shape(x, y - 1.8));
  walls(0, 5, -5.2, -1.7, 2.9, across);
  const top = chimney(-1.9, 2.3, 4.8, 6.5);
  roof(-5.7, 5.7, -2.2, 5.8, (x, y) => shape(x, y - 1.8), 0.27, top);
  roof(-0.5, 5.5, -5.7, 0.9, across, 0.25, null, [9, 9]);
  pane(0, 5.2, 2.5, 0.95, 1.9, 1.3);
  pane(0, 1.7, -3.7, 0.95, 1.3, 1.25);
  door(0, 1.7, -1.4, 1);
  pane(1, 5.2, 3.2, 0.95, 1.2, 1.25);
  pane(1, 5, -3.5, 0.95, 1.2, 1.25);
  pane(3, 5.2, -3.4, 0.95, 1.2, 1.25);
  pane(3, 5.2, -0.2, 0.95, 1.2, 1.25);
  pane(2, 5.3, -2.8, 0.95, 1.2, 1.25);
  pane(2, 5.3, 2.2, 0.95, 1.2, 1.25);
  return top;
}

/** An old farmhouse: long, low, of wood, its roof cut at both ends. */
function farm({ walls, roof, pane, chimney, door, porch }: Build): Smoke {
  const shape = pitched("x", 6.7, 3.2, 2.45, 5.5, 1.15, 4.9);
  walls(
    -6.4,
    6.4,
    -3.1,
    3.1,
    2.45,
    (x, y) => (Math.abs(x) > 5 ? 3.9 : shape(x, y)),
    "wood",
  );
  const top = chimney(0.6, 0.3, 4.7, 6.3, 0.36);
  roof(-7, 7, -3.75, 3.75, shape, 0.3, top, [18, 12]);
  for (const at of [-4.9, -2.9, 2.5, 4.8]) {
    pane(0, 3.1, at, 0.85, 0.95, 1.1);
  }
  door(0, 3.1, -0.2);
  porch(-0.2, 3.1, 2, 1.3);
  for (const side of [1, 3]) {
    pane(side, 6.4, -1.4, 0.85, 0.95, 1.1);
    pane(side, 6.4, 1.4, 0.85, 0.95, 1.1);
  }
  pane(2, 3.1, -4, 0.85, 0.95, 1.1);
  pane(2, 3.1, 0.6, 0.85, 0.95, 1.1);
  pane(2, 3.1, 4.2, 0.85, 0.95, 1.1);
  return top;
}

/** A newer one with its garage beside it. */
function garaged({ walls, roof, pane, chimney, door, box }: Build): Smoke {
  const shape = pitched("y", 4.6, 3.9, 3, 6.4);
  const main = (x: number, y: number) => shape(x + 1.7, y);
  walls(-5.6, 2.2, -4.5, 4.5, 3, main);
  walls(2.2, 5.9, -3.6, 2.6, 2.6, null);
  const top = chimney(-0.9, 1.4, 5.2, 7.2);
  roof(-6.15, 2.75, -5.05, 5.05, main, 0.26, top);
  roof(2.3, 6.2, -3.9, 2.9, (x) => 2.85 - (x - 2.2) * 0.07, 0.3, null, [7, 9]);
  box(2.75, 5.35, -3.68, -3.6, 0.1, 2.15, "white", 0.85);
  pane(0, 4.5, -3.7, 0.9, 1.9, 1.4);
  pane(0, 4.5, -1.7, 3.55, 1.5, 1.3);
  door(0, 4.5, 0.6, 1.1);
  pane(1, 2.2, 3.5, 0.95, 1, 1.25);
  pane(3, 5.6, -2.4, 0.95, 1.5, 1.3);
  pane(3, 5.6, 1.8, 0.95, 1.2, 1.3);
  pane(2, 4.5, 3.2, 0.95, 1.5, 1.3);
  pane(2, 4.5, 0.2, 0.95, 1.5, 1.3);
  pane(1, 5.9, -0.5, 1.2, 0.9, 0.7);
  return top;
}

/** A small one whose gables are cut off at the top. */
function little({ walls, roof, pane, chimney, door }: Build): Smoke {
  const shape = pitched("x", 4, 3.4, 2.6, 5.9, 1.3, 2.7);
  walls(-3.9, 3.9, -3.3, 3.3, 2.6, (x) => (Math.abs(x) > 3 ? 4.5 : 5.9));
  const top = chimney(-0.8, -0.3, 5, 6.7);
  roof(-4.4, 4.4, -3.9, 3.9, shape, 0.27, top);
  pane(0, 3.3, -2.3, 0.95, 1.2, 1.2);
  pane(0, 3.3, 2.3, 0.95, 1.2, 1.2);
  door(0, 3.3, 0);
  for (const side of [1, 3]) {
    pane(side, 3.9, 0, 0.95, 1.3, 1.2);
    pane(side, 3.9, 0, 2.95, 0.9, 0.85);
  }
  pane(2, 3.3, -1.7, 0.95, 1.2, 1.2);
  pane(2, 3.3, 1.7, 0.95, 1.2, 1.2);
  return top;
}

function shed({ walls, roof, door }: Build): Smoke {
  walls(-1.9, 1.9, -1.4, 1.4, 2, null, "wood");
  roof(
    -2.2,
    2.2,
    -1.8,
    1.7,
    (_, y) => 2.15 + (y + 1.8) * 0.16,
    0.26,
    null,
    [7, 6],
  );
  door(0, 1.4, 0.3, 1.1, "wood");
  return null;
}

/** Tiers of branches that hang under their snow. */
function spruce({ corner, noise, fine }: Build): Smoke {
  const [tiers, parts] = fine ? [9, 11] : [5, 7];
  for (let tier = 0; tier < tiers; tier++) {
    const share = tier / tiers;
    const [low, top] = [
      0.7 + share * 7.1,
      0.7 + share * 7.1 + 1.75 * (1 - share * 0.45),
    ];
    const reach = 2.15 * (1 - share) ** 0.85 + 0.12;
    const rim = Array.from({ length: parts }, (_, k): Spot => {
      const turn = ((k + tier * 0.37) / parts) * 2 * Math.PI;
      const far =
        reach * (0.68 + 0.62 * noise(k * 1.7 + tier * 3.1, tier * 2.3));
      return [
        Math.cos(turn) * far,
        Math.sin(turn) * far,
        low - 0.12 * far + 0.25 * noise(k * 2.1, tier + 9),
      ];
    });
    for (let k = 0; k < parts; k++) {
      const [a, b] = [rim[k], rim[(k + 1) % parts]];
      const middle: Spot = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0];
      const out_ = Math.hypot(middle[0], middle[1]);
      const normal: Spot = [
        (middle[0] / out_) * 0.72,
        (middle[1] / out_) * 0.72,
        0.69,
      ];
      const snowy = noise(k * 1.3 + 20, tier * 1.9);
      for (const [spot, own] of [
        [a, 0.62],
        [b, 0.62],
        [[0, 0, top], 1],
      ] as [Spot, number][]) {
        corner(spot, "needles", normal, own * 0.5 + snowy * 0.5);
      }
    }
  }
  return null;
}

/** A clipped hedge, 6 m long, with a cap of snow. */
function hedge({ corner, noise, face }: Build): Smoke {
  const [nx, ny] = [16, 4];
  const at = (column: number, row: number): Spot => {
    const [x, y] = [-3 + (6 * column) / nx, -0.45 + (0.9 * row) / ny];
    const edge =
      Math.min(1, Math.min(row, ny - row) / 1.2 + 0.25) *
      Math.min(1, Math.min(column, nx - column) / 1.5 + 0.35);
    return [
      x,
      y * (0.9 + 0.35 * noise(column * 0.8, row + 3)),
      0.95 + 0.3 * edge + 0.22 * noise(column * 0.7, row * 0.9 + 9),
    ];
  };
  for (let row = 0; row < ny; row++) {
    for (let column = 0; column < nx; column++) {
      face(
        [
          at(column, row),
          at(column + 1, row),
          at(column + 1, row + 1),
          at(column, row + 1),
        ],
        "snow",
        0.96,
      );
    }
  }
  for (let column = 0; column < nx; column++) {
    for (const [row, side] of [
      [0, -1],
      [ny, 1],
    ]) {
      const [a, b] = [at(column, row), at(column + 1, row)];
      for (const [spot, z] of [
        [a, 0],
        [b, 0],
        [b, 1],
        [a, 0],
        [b, 1],
        [a, 1],
      ] as [Spot, number][]) {
        corner(
          [spot[0], spot[1] * (z === 0 ? 1.12 : 1), z === 0 ? 0 : spot[2]],
          "needles",
          [0, side * 0.95, 0.3],
          0.25 + 0.2 * z,
        );
      }
    }
  }
  for (const [column, side] of [
    [0, -1],
    [nx, 1],
  ]) {
    for (let row = 0; row < ny; row++) {
      const [a, b] = [at(column, row), at(column, row + 1)];
      for (const [spot, z] of [
        [a, 0],
        [b, 0],
        [b, 1],
        [a, 0],
        [b, 1],
        [a, 1],
      ] as [Spot, number][]) {
        corner(
          [spot[0], spot[1], z === 0 ? 0 : spot[2]],
          "needles",
          [side * 0.95, 0, 0.3],
          0.3,
        );
      }
    }
  }
  return null;
}

/** A parked car, 4.1 m long, snowed in. */
function car({ face, corner, box }: Build): Smoke {
  // Seen from the side: how high the body and the glass are along its length.
  const body = [
    [-2.05, 0.62],
    [-1.95, 0.84],
    [-1.1, 0.95],
    [-0.62, 1.38],
    [0.75, 1.42],
    [1.5, 1],
    [2, 0.92],
    [2.06, 0.6],
  ] as const;
  for (const side of [-1, 1]) {
    for (let k = 0; k < body.length - 1; k++) {
      const [[x0, z0], [x1, z1]] = [body[k], body[k + 1]];
      const [b0, b1] = [Math.min(z0, 0.93), Math.min(z1, 0.93)];
      const spots: Spot[] = [
        [x0, side * 0.84, 0.28],
        [x1, side * 0.84, 0.28],
        [x1, side * 0.82, b1],
        [x0, side * 0.82, b0],
      ];
      face(side < 0 ? spots : spots.toReversed(), "paint", 0.85);
      if (z0 > 0.94 || z1 > 0.94) {
        const glass: Spot[] = [
          [x0, side * 0.82, b0],
          [x1, side * 0.82, b1],
          [x1, side * 0.68, z1],
          [x0, side * 0.68, z0],
        ];
        face(side < 0 ? glass : glass.toReversed(), "glass", 0);
      }
    }
    for (const x of [-1.3, 1.3]) {
      box(
        x - 0.32,
        x + 0.32,
        side * 0.86 - 0.06,
        side * 0.86 + 0.06,
        0,
        0.58,
        "wood",
        0.35,
      );
    }
  }
  for (let k = 0; k < body.length - 1; k++) {
    const [[x0, z0], [x1, z1]] = [body[k], body[k + 1]];
    const [w0, w1] = [z0, z1].map((z) =>
      mix(0.82, 0.68, clamp((z - 0.93) / 0.45)),
    );
    const climbs = Math.abs(z1 - z0) / Math.max(0.01, x1 - x0);
    const snowy = climbs < 1.5;
    const lie = snowy ? 0.13 : 0;
    face(
      [
        [x0, -w0, z0 + lie],
        [x1, -w1, z1 + lie],
        [x1, w1, z1 + lie],
        [x0, w0, z0 + lie],
      ],
      snowy ? "snow" : "paint",
      0.97,
    );
    if (snowy) {
      for (const side of [-1, 1]) {
        for (const [x, w, z] of [
          [x0, w0, z0],
          [x1, w1, z1],
          [x1, w1, z1 + lie],
          [x0, w0, z0],
          [x1, w1, z1 + lie],
          [x0, w0, z0 + lie],
        ]) {
          corner([x, side * w, z], "snow", [0, side * 0.8, 0.6], 0.95);
        }
      }
    }
  }
  return null;
}

const KINDS: [
  name: string,
  build: (to: Build) => Smoke,
  half: readonly [number, number],
][] = [
  ["cottage", cottage, [3.7, 4.4]],
  ["cube", cube, [4.6, 4.4]],
  ["steep", steep, [4.9, 4]],
  ["winged", winged, [5.2, 5.2]],
  ["farm", farm, [6.4, 3.1]],
  ["garaged", garaged, [5.9, 4.5]],
  ["little", little, [3.9, 3.3]],
  ["shed", shed, [1.9, 1.4]],
  ["spruce", spruce, [0.8, 0.8]],
  ["hedge", hedge, [3, 0.45]],
  ["car", car, [2, 0.8]],
];
/** So many of them are houses. */
export const HOMES = 7;
export const [SHED, SPRUCE, HEDGE, CAR] = [7, 8, 9, 10];
/** Half the length and depth of each kind. */
export const HALVES = KINDS.map((kind) => kind[2]);

/** All kinds, near by (`fine`) or for a picture from far above. */
export const buildHomes = (fine: boolean): Home[] =>
  KINDS.map(([name, build, half]) => {
    const to = builder(name, fine);
    const smoke = build(to);
    return { corners: Float32Array.from(to.out), half, smoke };
  });
