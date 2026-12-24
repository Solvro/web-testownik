import { CORE, createStars, dayRadius } from "../story/sampling";
import type { Star } from "../story/sampling";
import type { Semester } from "../story/semester";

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
  /** Hours, months and the busiest hour. Off when they would be made up. */
  guides: boolean;
}

/** The semester without when and what: only how much and how well. */
export function withoutActivity(semester: Semester): Semester {
  return {
    ...semester,
    grid: null,
    hours: Array.from({ length: 24 }, () => 0),
    peakHour: null,
    busiestWeek: null,
  };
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

/** The galaxy from above, as ink on paper. */
export function drawChart(
  context: CanvasRenderingContext2D,
  semester: Semester,
  chart: Chart,
): void {
  const { x, y, radius, font, guides } = chart;
  const label = radius * 0.085;
  context.save();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = Math.max(0.75, radius * 0.003);
  context.strokeStyle = INK_LIGHT;
  circle(context, x, y, radius * CORE);
  context.stroke();
  circle(context, x, y, radius * 1.02);
  context.stroke();

  if (guides) {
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
  }

  drawStars(context, createStars(semester), chart);

  if (guides && semester.grid !== null) {
    const { grid } = semester;
    context.font = `600 ${(label * 0.72).toString()}px ${font}`;
    context.lineJoin = "round";
    context.lineWidth = label * 0.36;
    context.strokeStyle = PAPER;
    context.fillStyle = GOLD;
    for (let day = 0; day < grid.days; day++) {
      const date = new Date(grid.start.getTime() + day * 86_400_000);
      if (day === 0 || date.getUTCDate() === 1) {
        const text = SHORT_MONTHS[date.getUTCMonth()];
        // Along the line to 3 o'clock, just outside each month's first day.
        const at = dayRadius(Math.min(day + 9, grid.days), grid.days) * radius;
        const angle = (9 / 24) * 2 * Math.PI;
        const textX = x + Math.sin(angle) * at;
        const textY = y - Math.cos(angle) * at;
        context.strokeText(text, textX, textY);
        context.fillText(text, textX, textY);
      }
    }
  }
  context.restore();
}
