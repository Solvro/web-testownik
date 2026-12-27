import { loadBytes } from "./gl";
import { clamp } from "./math";

/**
 * Finds a face in a picture, on the device of whoever looks at it: the picture goes nowhere.
 * A decision tree after another compares pairs of pixels in a round part of the picture; most
 * parts are out after a few. Method and trained data: pico by Nenad Markuš, MIT, see NOTICE.md.
 */
export interface Finder {
  depth: number;
  /** For each tree four offsets for every node, the first four unused. */
  codes: Int8Array;
  leaves: Float32Array;
  limits: Float32Array;
}

/** Brightness of a picture, row by row. */
export interface Gray {
  pixels: Uint8Array;
  width: number;
  height: number;
}

/** In pixels: the middle between the eyes and the mouth, and how large it is. */
export interface Face {
  x: number;
  y: number;
  size: number;
  /** How sure it is, more than 0. */
  sure: number;
}

export function readFinder(file: ArrayBuffer): Finder {
  const view = new DataView(file);
  const depth = view.getInt32(8, true);
  const trees = view.getInt32(12, true);
  const ends = 2 ** depth;
  const codes = new Int8Array(trees * ends * 4);
  const leaves = new Float32Array(trees * ends);
  const limits = new Float32Array(trees);
  let at = 16;
  for (let tree = 0; tree < trees; tree++) {
    codes.set(new Int8Array(file, at, ends * 4 - 4), tree * ends * 4 + 4);
    at += ends * 4 - 4;
    for (let leaf = 0; leaf < ends; leaf++, at += 4) {
      leaves[tree * ends + leaf] = view.getFloat32(at, true);
    }
    limits[tree] = view.getFloat32(at, true);
    at += 4;
  }
  return { depth, codes, leaves, limits };
}

/** How much this part of the picture is a face; 0 when it is none. */
function likeness(
  { depth, codes, leaves, limits }: Finder,
  { pixels, width }: Gray,
  x: number,
  y: number,
  size: number,
  turn: number,
): number {
  const ends = 2 ** depth;
  const along = (Math.cos(turn) * size) / 256;
  const across = (Math.sin(turn) * size) / 256;
  const pixel = (code: number) => {
    const down = codes[code];
    const right = codes[code + 1];
    return pixels[
      Math.floor(y + down * along + right * across) * width +
        Math.floor(x + right * along - down * across)
    ];
  };
  let sum = 0;
  for (const [tree, limit] of limits.entries()) {
    let node = 1;
    for (let level = 0; level < depth; level++) {
      const code = (tree * ends + node) * 4;
      node = 2 * node + (pixel(code) <= pixel(code + 2) ? 1 : 0);
    }
    sum += leaves[tree * ends + node - ends];
    if (sum <= limit) {
      return 0;
    }
  }
  return sum - (limits.at(-1) ?? 0);
}

/** How much two square parts have in common, 0 to 1. */
function shared(a: Face, b: Face): number {
  const along = (p: number, q: number) =>
    Math.max(
      0,
      Math.min(p + a.size / 2, q + b.size / 2) -
        Math.max(p - a.size / 2, q - b.size / 2),
    );
  const both = along(a.x, b.x) * along(a.y, b.y);
  return both / (a.size ** 2 + b.size ** 2 - both);
}

/** The smallest face that is looked for, as a share of the shorter side. */
const SMALLEST = 0.12;
/** Many parts that lie nearly on each other agree about a real face. */
const SURE = 12;

/** People lean their heads in photos: when no upright face is there, these are tried, in radians. */
const LEANS = [-0.35, 0.35] as const;

/** Every face in the picture. */
export function facesIn(finder: Finder, picture: Gray): Face[] {
  const upright = facesAt(finder, picture, 0);
  return upright.length > 0
    ? upright
    : LEANS.flatMap((turn) => facesAt(finder, picture, turn));
}

function facesAt(finder: Finder, picture: Gray, turn: number): Face[] {
  const { width, height } = picture;
  const side = Math.min(width, height);
  const found: Face[] = [];
  for (let size = Math.max(24, side * SMALLEST); size <= side; size *= 1.1) {
    const whole = Math.floor(size);
    const step = Math.max(1, Math.floor(whole * 0.08));
    // Turned, the corners of the part reach further.
    const edge =
      Math.floor((whole / 2) * (Math.cos(turn) + Math.abs(Math.sin(turn)))) + 1;
    for (let y = edge; y <= height - edge; y += step) {
      for (let x = edge; x <= width - edge; x += step) {
        const sure = likeness(finder, picture, x, y, whole, turn);
        if (sure > 0) {
          found.push({ x, y, size: whole, sure });
        }
      }
    }
  }
  const faces: Face[] = [];
  let left = found.toSorted((a, b) => b.sure - a.sure);
  while (left.length > 0) {
    const [best] = left;
    const same = left.filter((one) => shared(best, one) > 0.2);
    left = left.filter((one) => !same.includes(one));
    const mean = (value: (face: Face) => number) =>
      same.reduce((sum, one) => sum + value(one), 0) / same.length;
    faces.push({
      x: mean((one) => one.x),
      y: mean((one) => one.y),
      size: mean((one) => one.size),
      sure: same.reduce((sum, one) => sum + one.sure, 0),
    });
  }
  return faces.filter(({ sure }) => sure > SURE);
}

/** The square of a picture that is seen in the hood. */
export interface Square {
  left: number;
  top: number;
  side: number;
}

/** Nobody could look: people sit a little above the middle of the square that a profile picture is. */
const UNKNOWN = { size: 0.7, y: 0.46 } as const;
/** No face, so a drawing, an animal, letters: nearly all of it. */
const NOBODY = { size: 0.92, y: 0.5 } as const;
/** How much more than the face itself the hood shows, so that frost covers no eye and no mouth; and how far below its middle that is: hair needs more room than the chin. */
const ROOM = 1.34;
const LOWER = -0.03;
/** Fewer pixels than this would only be a blur. */
const FEWEST = 72;

/**
 * The first picture with a face in it. When there is none, the last one that could be loaded, and
 * when nobody could look, the first one. Null when none could be loaded.
 */
export async function firstWithFace<Picture extends { close: () => void }>(
  urls: readonly string[],
  load: (url: string) => Promise<Picture>,
  look: (picture: Picture) => Promise<Face[] | null>,
): Promise<{ picture: Picture; faces: Face[] | null } | null> {
  let best: { picture: Picture; faces: Face[] | null } | null = null;
  for (const url of urls) {
    let picture: Picture;
    try {
      picture = await load(url);
    } catch {
      continue;
    }
    best?.picture.close();
    best = { picture, faces: await look(picture) };
    if (best.faces === null || best.faces.length > 0) {
      break;
    }
  }
  return best;
}

/** What the hood shows: the largest face, or when there is none, the middle. Null when nobody could look. */
export function squareOf(
  width: number,
  height: number,
  faces: readonly Face[] | null,
): Square {
  const whole = Math.min(width, height);
  // The one it is about is large, and near the middle.
  const weight = ({ x, y, size }: Face) =>
    size * (1 - 0.6 * (Math.hypot(x - width / 2, y - height / 2) / whole));
  const face = faces?.toSorted((a, b) => weight(b) - weight(a)).at(0);
  if (face === undefined) {
    const middle = faces === null ? UNKNOWN : NOBODY;
    const side = whole * middle.size;
    return {
      left: (width - side) / 2,
      top: height / 2 + whole * (middle.y - 0.5) - side / 2,
      side,
    };
  }
  const side = clamp(face.size * ROOM, Math.min(FEWEST, whole), whole);
  // A face at the edge stays in the middle of the hood as far as the picture goes.
  return {
    left: clamp(face.x - side / 2, 0, width - side),
    top: clamp(face.y + face.size * LOWER - side / 2, 0, height - side),
    side,
  };
}

/** A face is looked for in a picture whose sides are not longer than these. */
const LOOK = { short: 320, long: 960 } as const;

/** The faces in a photo, in its own pixels; null when nobody could look. */
export async function facesInPhoto(
  photo: ImageBitmap,
  finderUrl: string,
): Promise<Face[] | null> {
  try {
    const finder = readFinder(await loadBytes(finderUrl));
    const scale = Math.min(
      1,
      LOOK.short / Math.min(photo.width, photo.height),
      LOOK.long / Math.max(photo.width, photo.height),
    );
    const canvas = document.createElement("canvas");
    const width = Math.max(1, Math.round(photo.width * scale));
    const height = Math.max(1, Math.round(photo.height * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) {
      return null;
    }
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(photo, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const pixels = new Uint8Array(width * height);
    for (let index = 0; index < pixels.length; index++) {
      const at = index * 4;
      pixels[index] =
        0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2];
    }
    return facesIn(finder, { pixels, width, height }).map((face) => ({
      x: face.x / scale,
      y: face.y / scale,
      size: face.size / scale,
      sure: face.sure,
    }));
  } catch {
    return null;
  }
}
