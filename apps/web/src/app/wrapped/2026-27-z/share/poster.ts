import { env } from "@/env";

import { WINTER_2027 } from "../../editions";
import {
  INK,
  PAPER,
  drawChart,
  drawLegend,
  drawOrnament,
} from "../atlas/chart";
import { digits } from "../fonts";
import { starScale } from "../story/captions";
import { formatNumber, plural } from "../story/plural";
import { MAX_STARS } from "../story/sampling";
import type { Semester } from "../story/semester";

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1920;
const MARGIN = 96;
const INK_SOFT = "#44578a";

/** Numbers only, or with the chart of when the answers were given. */
export type PosterKind = "numbers" | "hours";

export interface PosterOptions {
  kind: PosterKind;
  /** Show the ranking band. */
  rank: boolean;
}

export interface Poster {
  blob: Blob;
  url: string;
}

/** What stands on the image. Never a name, a quiz or a question. */
export function posterFacts(
  semester: Semester,
  { rank }: Pick<PosterOptions, "rank">,
): { value: string; label: string }[] {
  const { answers, minutes, accuracyPercent, correct, rankBand } = semester;
  const hours = Math.floor(minutes / 60);
  return [
    {
      value: formatNumber(answers),
      label: plural(answers, "odpowiedź", "odpowiedzi", "odpowiedzi"),
    },
    hours > 0
      ? { value: formatNumber(hours), label: "godz. nauki" }
      : { value: minutes.toString(), label: "min nauki" },
    accuracyPercent === null
      ? {
          value: `${correct.toString()}/${answers.toString()}`,
          label: "dobrze",
        }
      : { value: accuracyPercent.toString(), label: "procent dobrych" },
    ...(rank && rankBand !== null
      ? [{ value: rankBand.toString(), label: "procent najwytrwalszych" }]
      : []),
  ];
}

/**
 * Where the numbers stand. The answers have a row of their own: next to another
 * number, "12 144" and "120" would read as one.
 */
export function placeFacts<T>(facts: T[]) {
  const full = POSTER_WIDTH - 2 * MARGIN;
  const gap = 48;
  const width = (full - gap * (facts.length - 2)) / (facts.length - 1);
  return facts.map((fact, index) =>
    index === 0
      ? { ...fact, x: MARGIN, y: 1456, width: full, size: 176 }
      : {
          ...fact,
          x: MARGIN + (index - 1) * (width + gap),
          y: 1650,
          width,
          size: 124,
        },
  );
}

export function posterAddress(site: string): string {
  return `${new URL(site).host}${WINTER_2027.path}`;
}

/** The largest size, up to `size`, at which the text fits the width. */
function fitFont(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  size: number,
  font: (size: number) => string,
): void {
  context.font = font(size);
  const measured = context.measureText(text).width;
  if (measured > width) {
    context.font = font(Math.floor((size * width) / measured));
  }
}

export async function createPoster(
  semester: Semester,
  options: PosterOptions,
): Promise<Poster> {
  const canvas = document.createElement("canvas");
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas is not available");
  }
  const sans = getComputedStyle(document.body).fontFamily;
  const figures = digits.style.fontFamily;
  await Promise.all([
    document.fonts.load(`900 100px ${figures}`, "0123456789"),
    document.fonts.load(`600 40px ${sans}`),
    document.fonts.load(`800 40px ${sans}`),
  ]);

  context.fillStyle = PAPER;
  context.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  context.fillStyle = INK;
  context.textBaseline = "alphabetic";
  context.font = `800 84px ${sans}`;
  context.fillText("Mój semestr", MARGIN, 190);
  context.fillText("w Testowniku", MARGIN, 280);
  context.fillStyle = INK_SOFT;
  fitFont(
    context,
    semester.label,
    POSTER_WIDTH - 2 * MARGIN,
    40,
    (size) => `600 ${size.toString()}px ${sans}`,
  );
  context.fillText(semester.label, MARGIN, 350);

  if (options.kind === "hours") {
    drawChart(context, semester, {
      x: POSTER_WIDTH / 2,
      y: 790,
      radius: 338,
      font: sans,
    });
    context.fillStyle = INK_SOFT;
    drawLegend(context, { x: MARGIN, y: 1236, size: 27, font: sans });
    context.font = `600 27px ${sans}`;
    context.fillText(
      "Kąt to godzina, od środka do brzegu mijają tygodnie.",
      MARGIN,
      1271,
    );
    if (semester.answers > MAX_STARS) {
      context.fillText(starScale(semester.answers, "kropka"), MARGIN, 1306);
    }
  } else {
    drawOrnament(context, POSTER_WIDTH / 2, 826, 410);
  }

  for (const { value, label, x, y, width, size } of placeFacts(
    posterFacts(semester, options),
  )) {
    context.fillStyle = INK;
    fitFont(
      context,
      value,
      width,
      size,
      (fitted) => `900 ${fitted.toString()}px ${figures}, ${sans}`,
    );
    context.fillText(value, x, y);
    context.fillStyle = INK_SOFT;
    context.font = `600 40px ${sans}`;
    const lines =
      context.measureText(label).width > width ? label.split(" ") : [label];
    for (const [index, line] of lines.entries()) {
      fitFont(
        context,
        line,
        width,
        40,
        (fitted) => `600 ${fitted.toString()}px ${sans}`,
      );
      context.fillText(line, x, y + 54 + index * 44);
    }
  }
  context.fillStyle = INK;
  const address = posterAddress(env.NEXT_PUBLIC_SITE_URL);
  fitFont(
    context,
    address,
    POSTER_WIDTH - 2 * MARGIN,
    36,
    (size) => `600 ${size.toString()}px ${sans}`,
  );
  context.fillText(address, MARGIN, POSTER_HEIGHT - 88);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (blob === null) {
    throw new Error("The image could not be created");
  }
  return { blob, url: URL.createObjectURL(blob) };
}

/** What the image shows, for people who cannot see it. */
export function posterDescription(
  semester: Semester,
  options: PosterOptions,
): string {
  const facts = posterFacts(semester, options)
    .map(({ value, label }) => `${value} ${label}`)
    .join(", ");
  return options.kind === "hours"
    ? `Obrazek z wykresem godzin i tygodni nauki: ${facts}.`
    : `Obrazek z liczbami: ${facts}. Galaktyka to tylko ozdoba.`;
}
