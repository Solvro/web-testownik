import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import type { Face, Gray } from "./face";
import { facesIn, firstWithFace, readFinder, squareOf } from "./face";
import { clamp, mix } from "./math";

const file = readFileSync(
  path.join(
    import.meta.dirname,
    "../../../../../public/images/wrapped/slady/facefinder.bin",
  ),
);
const finder = readFinder(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
);

/** The figure of the film in its hood, 24 by 24, each digit a brightness from 0 to f. */
const FACE = [
  "aa88875433333333346789ab",
  "a9874334432222334334689a",
  "986333433222221133334689",
  "973233333234333223333479",
  "842234454555555444323368",
  "632246656666666665432247",
  "431257666666666666532236",
  "321257666666666666642235",
  "321367666666666667752234",
  "320368777777777666762134",
  "320278656677765555773133",
  "320187555467765566684133",
  "330187655557755445786033",
  "330188554456654556785033",
  "421079655566555667785033",
  "431069766666556667786143",
  "432079777666556777784243",
  "533039777776766788772334",
  "533206877766757788773434",
  "633315877776777778874445",
  "653433877766655678854344",
  "755453588765556778643455",
  "865434567776666766544467",
  "875554445556665554444575",
];
const lightOf = (row: number, column: number) =>
  Number.parseInt(FACE[clamp(row, 0, 23)][clamp(column, 0, 23)], 16) * 16;

/** Gray, with that face at these places. */
const picture = (
  width: number,
  height: number,
  faces: [x: number, y: number, size: number][],
): Gray => {
  const pixels = new Uint8Array(width * height).fill(120);
  for (const [middle, down, size] of faces) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [row, column] = [y, x].map((at) => (at / size) * 24 - 0.5);
        const [top, left] = [Math.floor(row), Math.floor(column)];
        pixels[(y + down - size / 2) * width + x + middle - size / 2] = mix(
          mix(lightOf(top, left), lightOf(top, left + 1), column - left),
          mix(
            lightOf(top + 1, left),
            lightOf(top + 1, left + 1),
            column - left,
          ),
          row - top,
        );
      }
    }
  }
  return { pixels, width, height };
};

describe("the face in the hood", () => {
  it.each([
    [320, 320, 160, 160, 200],
    [320, 420, 90, 110, 90],
    [900, 320, 760, 200, 110],
  ])(
    "is found where it is in a picture of %i by %i",
    (width, height, x, y, size) => {
      const faces = facesIn(finder, picture(width, height, [[x, y, size]]));
      expect(faces).toHaveLength(1);
      expect(Math.abs(faces[0].x - x)).toBeLessThan(size * 0.15);
      expect(Math.abs(faces[0].y - y)).toBeLessThan(size * 0.2);
    },
  );

  it("is not seen where there is none", () => {
    expect(facesIn(finder, picture(320, 320, []))).toEqual([]);
    expect(facesIn(finder, picture(1, 1, []))).toEqual([]);
    const pixels = Uint8Array.from({ length: 320 * 240 }, (_, index) =>
      index % 320 < 160 === index < 160 * 240 ? 30 : 220,
    );
    expect(facesIn(finder, { pixels, width: 320, height: 240 })).toEqual([]);
  });

  it("is in the middle of what is shown, and all of that is in the picture", () => {
    const { left, top, side } = squareOf(400, 600, [
      { x: 150, y: 200, size: 120, sure: 50 },
    ]);
    expect(left + side / 2).toBeCloseTo(150);
    expect(Math.abs(top + side / 2 - 200)).toBeLessThan(12);
    expect(side).toBeGreaterThan(120);

    for (const [x, y, size] of [
      [30, 40, 60],
      [390, 590, 100],
      [200, 300, 399],
      [200, 300, 5],
    ]) {
      const square = squareOf(400, 600, [{ x, y, size, sure: 50 }]);
      expect(square.left).toBeGreaterThanOrEqual(0);
      expect(square.top).toBeGreaterThanOrEqual(0);
      expect(square.left + square.side).toBeLessThanOrEqual(400);
      expect(square.top + square.side).toBeLessThanOrEqual(600);
    }
  });

  it("is the large one of several", () => {
    const { left, side } = squareOf(600, 400, [
      { x: 80, y: 80, size: 50, sure: 300 },
      { x: 350, y: 200, size: 160, sure: 40 },
    ]);
    expect(left + side / 2).toBeCloseTo(350);
  });

  it("shows the middle of a picture without a face, and more of it than when nobody could look", () => {
    const [none, unknown] = [squareOf(300, 200, []), squareOf(300, 200, null)];
    expect(none.left + none.side / 2).toBeCloseTo(150);
    expect(none.top + none.side / 2).toBeCloseTo(100);
    expect(none.side).toBeGreaterThan(unknown.side);
    expect(none.side).toBeLessThanOrEqual(200);
  });
});

const FOUND: Face = { x: 5, y: 5, size: 4, sure: 20 };
const later = async () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
/** Which of two pictures is taken, and which were closed; one that is not given does not load. */
async function choose(pictures: Record<string, Face[] | null>) {
  const closed: string[] = [];
  const found = await firstWithFace(
    ["original", "own"],
    async (url) => {
      await later();
      if (!(url in pictures)) {
        throw new Error("missing");
      }
      return { url, close: () => closed.push(url) };
    },
    async ({ url }) => {
      await later();
      return pictures[url];
    },
  );
  return { url: found?.picture.url ?? null, closed };
}

describe("firstWithFace", () => {
  it("takes the first picture that shows a face", async () => {
    await expect(choose({ original: [FOUND], own: [FOUND] })).resolves.toEqual({
      url: "original",
      closed: [],
    });
    await expect(choose({ original: [], own: [FOUND] })).resolves.toEqual({
      url: "own",
      closed: ["original"],
    });
  });

  it("goes on without a picture that is missing or has nobody in it", async () => {
    await expect(choose({ own: [] })).resolves.toMatchObject({ url: "own" });
    await expect(choose({ original: [] })).resolves.toEqual({
      url: "original",
      closed: [],
    });
    await expect(choose({ original: [], own: [] })).resolves.toMatchObject({
      url: "own",
    });
    await expect(choose({})).resolves.toMatchObject({ url: null });
  });

  it("keeps the first one when nobody could look", async () => {
    await expect(choose({ original: null, own: null })).resolves.toMatchObject({
      url: "original",
    });
  });
});
