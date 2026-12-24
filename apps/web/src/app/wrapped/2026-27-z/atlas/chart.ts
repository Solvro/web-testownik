import { CORE, createStars, dayRadius } from "../story/sampling";
import type { Star } from "../story/sampling";
import type { ActivityGrid, Semester } from "../story/semester";

export const PAPER = "#e9eff6";
export const INK = "#14337a";
const INK_LIGHT = "rgb(20 51 122 / 22%)";
const EMBER = "#c8391b";
const GOLD = "#a86a00";

const SHORT_MONTHS = [
  "sty",
  "lut",
  "mar",
  "kwi",
  "maj",
  "cze",
  "lip",
  "sie",
  "wrz",
  "paź",
  "lis",
  "gru",
];

interface Chart {
  x: number;
  y: number;
  /** Radius of the disc; labels reach about 1.2 times as far. */
  radius: number;
  font: string;
}

function circle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
}

function drawStars(
  context: CanvasRenderingContext2D,
  stars: Star[],
  { x, y, radius }: Chart,
): void {
  const size =
    radius * 0.0052 * Math.min(4, (3000 / Math.max(stars.length, 1)) ** 0.36);
  context.lineWidth = Math.max(0.6, size * 0.55);
  for (const correct of [true, false]) {
    // Two paths instead of thousands: right answers are dots, wrong ones rings.
    context.beginPath();
    for (const star of stars) {
      if (star.correct === correct) {
        const angle = star.turn * 2 * Math.PI;
        const dotX = x + Math.sin(angle) * star.radius * radius;
        const dotY = y - Math.cos(angle) * star.radius * radius;
        const dot = size * (0.7 + star.seed * 0.7) * (correct ? 1 : 1.15);
        context.moveTo(dotX + dot, dotY);
        context.arc(dotX, dotY, dot, 0, 2 * Math.PI);
      }
    }
    if (correct) {
      context.fillStyle = INK;
      context.fill();
    } else {
      context.strokeStyle = EMBER;
      context.stroke();
    }
  }
}

/** The middle of the four quietest hours, where labels cover the least. */
function quietTurn(hours: readonly number[]): number {
  let quietest = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let start = 0; start < 24; start++) {
    const sum = [0, 1, 2, 3].reduce(
      (result, step) => result + hours[(start + step) % 24],
      0,
    );
    if (sum < least) {
      least = sum;
      quietest = start;
    }
  }
  return (quietest + 2) / 24;
}

/** Whether any two three-letter names would touch. */
function overlaps(places: { x: number; y: number }[], size: number): boolean {
  return places.some((a, index) =>
    places
      .slice(index + 1)
      .some(
        (b) =>
          Math.abs(a.x - b.x) < size * 2 && Math.abs(a.y - b.y) < size * 1.1,
      ),
  );
}

function drawMonths(
  context: CanvasRenderingContext2D,
  semester: Semester,
  grid: ActivityGrid,
  { x, y, radius, font }: Chart,
  size: number,
): void {
  const angle = quietTurn(semester.hours) * 2 * Math.PI;
  context.font = `600 ${size.toString()}px ${font}`;
  context.lineJoin = "round";
  context.lineWidth = size * 0.36;
  context.strokeStyle = PAPER;
  context.fillStyle = GOLD;
  const months: { text: string; at: number }[] = [];
  for (let day = 0; day < grid.days; day++) {
    const date = new Date(grid.start.getTime() + day * 86_400_000);
    if (day === 0 || date.getUTCDate() === 1) {
      months.push({
        text: SHORT_MONTHS[date.getUTCMonth()],
        // Halfway through the month.
        at: dayRadius(Math.min(day + 15, grid.days), grid.days) * radius,
      });
    }
  }
  // Rings get narrow towards the rim, so the names fan out until all of them fit.
  const fan = (step: number) =>
    months.map(({ text, at }, index) => {
      const turn = angle + (index - (months.length - 1) / 2) * step;
      return { text, x: x + Math.sin(turn) * at, y: y - Math.cos(turn) * at };
    });
  let step = 0;
  let places = fan(step);
  while (step < 0.6 && overlaps(places, size)) {
    step += 0.02;
    places = fan(step);
  }
  for (const place of places) {
    context.strokeText(place.text, place.x, place.y);
    context.fillText(place.text, place.x, place.y);
  }
}

/**
 * The same small spiral for everybody. Nobody can take it for a chart of when
 * someone studies.
 */
export function drawOrnament(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  const DOTS = 72;
  context.save();
  context.translate(x, y);
  context.rotate(-0.42);
  context.scale(1, 0.46);
  context.strokeStyle = INK_LIGHT;
  context.lineWidth = Math.max(0.75, radius * 0.005);
  for (const ring of [0.5, 0.76, 1]) {
    circle(context, 0, 0, radius * ring);
    context.stroke();
  }
  context.fillStyle = INK;
  for (let arm = 0; arm < 2; arm++) {
    for (let dot = 0; dot < DOTS; dot++) {
      const along = dot / (DOTS - 1);
      const angle = arm * Math.PI + along ** 0.7 * 4.6;
      const r = radius * (0.17 + 0.83 * along);
      circle(
        context,
        Math.cos(angle) * r,
        Math.sin(angle) * r,
        radius * (0.034 - 0.024 * along),
      );
      context.fill();
    }
  }
  context.fillStyle = GOLD;
  circle(context, 0, 0, radius * 0.1);
  context.fill();
  context.restore();
}

/** What the two kinds of marks mean. The text keeps the current colour. */
export function drawLegend(
  context: CanvasRenderingContext2D,
  { x, y, size, font }: { x: number; y: number; size: number; font: string },
): void {
  const mark = size * 0.26;
  const text = context.fillStyle;
  let at = x;
  context.save();
  context.font = `600 ${size.toString()}px ${font}`;
  for (const [index, label] of ["dobra odpowiedź", "błędna"].entries()) {
    circle(context, at + mark, y - size * 0.33, mark);
    if (index === 0) {
      context.fillStyle = INK;
      context.fill();
    } else {
      context.strokeStyle = EMBER;
      context.lineWidth = mark * 0.5;
      context.stroke();
    }
    context.fillStyle = text;
    context.fillText(label, at + mark * 3.4, y);
    at += mark * 3.4 + context.measureText(label).width + size * 1.3;
  }
  context.restore();
}

/** The galaxy from above, as ink on paper. */
export function drawChart(
  context: CanvasRenderingContext2D,
  semester: Semester,
  chart: Chart,
): void {
  const { x, y, radius, font } = chart;
  const label = Math.max(14, radius * 0.085);
  context.save();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = Math.max(0.75, radius * 0.003);
  context.strokeStyle = INK_LIGHT;
  circle(context, x, y, radius * CORE);
  context.stroke();
  circle(context, x, y, radius * 1.02);
  context.stroke();

  const { grid, peakHour } = semester;
  if (peakHour !== null) {
    const from = ((peakHour / 24) * 2 - 0.5) * Math.PI;
    context.fillStyle = "rgb(230 160 30 / 24%)";
    context.beginPath();
    context.arc(x, y, radius * 1.02, from, from + Math.PI / 12);
    context.arc(x, y, radius * CORE, from + Math.PI / 12, from, true);
    context.fill();
  }
  context.strokeStyle = INK;
  context.beginPath();
  for (let hour = 0; hour < 24; hour++) {
    const angle = (hour / 24) * 2 * Math.PI;
    const end = hour % 6 === 0 ? 1.08 : 1.045;
    context.moveTo(
      x + Math.sin(angle) * radius * 1.02,
      y - Math.cos(angle) * radius * 1.02,
    );
    context.lineTo(
      x + Math.sin(angle) * radius * end,
      y - Math.cos(angle) * radius * end,
    );
  }
  context.stroke();
  context.fillStyle = INK;
  context.font = `600 ${label.toString()}px ${font}`;
  for (const hour of [0, 6, 12, 18]) {
    const angle = (hour / 24) * 2 * Math.PI;
    context.fillText(
      hour.toString(),
      x + Math.sin(angle) * radius * 1.155,
      y - Math.cos(angle) * radius * 1.155,
    );
  }
  if (grid !== null) {
    context.strokeStyle = INK_LIGHT;
    for (let day = 1; day < grid.days; day++) {
      const date = new Date(grid.start.getTime() + day * 86_400_000);
      if (date.getUTCDate() === 1) {
        circle(context, x, y, dayRadius(day, grid.days) * radius);
        context.stroke();
      }
    }
  }

  drawStars(context, createStars(semester), chart);

  if (semester.grid !== null) {
    drawMonths(context, semester, semester.grid, chart, label * 0.86);
  }
  context.restore();
}
