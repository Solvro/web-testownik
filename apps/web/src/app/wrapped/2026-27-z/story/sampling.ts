import seedrandom from "seedrandom";

import { FEW_ANSWERS } from "./semester";
import type { Semester } from "./semester";

/** Drawing more answer stars than this only makes the disc whiter. */
export const MAX_STARS = 6000;
/** The dark core, as a share of the disc's radius. */
export const CORE = 0.2;

export interface Star {
  hour: number;
  week: number;
  correct: boolean;
  /** Clockwise from midnight, in turns. */
  turn: number;
  /** From the centre, 1 at the rim. */
  radius: number;
  /** 0 to 1 within the layer of correct or wrong answers. */
  height: number;
  /** 0 to 1, for size and brightness. */
  seed: number;
}

/** Split `count` items by weight. Always adds up to `count`. */
export function apportion(weights: readonly number[], count: number): number[] {
  const sum = weights.reduce((result, weight) => result + weight, 0);
  if (sum === 0) {
    return weights.map(() => 0);
  }
  const quotas = weights.map((weight) => (weight / sum) * count);
  const seats = quotas.map((quota) => Math.floor(quota));
  let left = count - seats.reduce((result, seat) => result + seat, 0);
  const order = quotas
    .map((quota, index) => ({ index, rest: quota - Math.floor(quota) }))
    .toSorted((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) {
      break;
    }
    seats[index]++;
    left--;
  }
  return seats;
}

/** Radius at which a day begins. Every day gets the same area of the disc. */
export function dayRadius(day: number, days: number): number {
  return Math.sqrt(CORE ** 2 + (1 - CORE ** 2) * (day / days));
}

/**
 * One star per answer, or an even sample. Right and wrong answers are split
 * first, so that a rare kind keeps its share however thinly it is spread.
 */
export function createStars(semester: Semester): Star[] {
  const { answers, correct, wrong, grid, hours } = semester;
  const count = Math.min(answers, MAX_STARS);
  const [correctStars, wrongStars] = apportion([correct, wrong], count);
  const random = seedrandom("wrapped-2026-27-z");
  const weeks = grid?.weeks ?? 1;
  const days = grid?.days ?? 7;
  const flat = hours.every((weight) => weight === 0);
  const stars: Star[] = [];

  for (const [kind, kindCount] of [correctStars, wrongStars].entries()) {
    const isCorrect = kind === 0;
    const weights =
      grid === null
        ? hours.map((weight) => (flat ? 1 : weight))
        : grid.total.map((total, cell) =>
            isCorrect ? grid.correct[cell] : total - grid.correct[cell],
          );
    for (const [cell, cellCount] of apportion(weights, kindCount).entries()) {
      const week = Math.floor(cell / 24);
      const hour = cell % 24;
      const from = week * 7;
      const to = Math.min(from + 7, days);
      for (let index = 0; index < cellCount; index++) {
        stars.push({
          hour,
          week,
          correct: isCorrect,
          turn: (hour + random()) / 24,
          radius: dayRadius(from + random() * (to - from), days),
          height: random(),
          seed: random(),
        });
      }
    }
  }
  return weeks > 1
    ? stars.toSorted((a, b) => a.week - b.week || a.radius - b.radius)
    : stars;
}

/** How many answers one star stands for. */
export function answersPerStar(answers: number): number {
  return Math.max(1, answers / MAX_STARS);
}

/** Few stars are joined to their neighbours: a minimum spanning tree. */
export function constellationLines(stars: readonly Star[]): [number, number][] {
  if (stars.length < 2 || stars.length >= FEW_ANSWERS) {
    return [];
  }
  const points = stars.map(({ turn, radius }) => [
    Math.sin(turn * 2 * Math.PI) * radius,
    Math.cos(turn * 2 * Math.PI) * radius,
  ]);
  const distance = (a: number, b: number) =>
    Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
  const nearest = stars.map((_, index) => ({
    from: 0,
    at: distance(0, index),
  }));
  const left = new Set(stars.keys());
  left.delete(0);
  const lines: [number, number][] = [];
  while (left.size > 0) {
    let next = -1;
    for (const index of left) {
      if (next === -1 || nearest[index].at < nearest[next].at) {
        next = index;
      }
    }
    left.delete(next);
    lines.push([nearest[next].from, next]);
    for (const index of left) {
      const at = distance(next, index);
      if (at < nearest[index].at) {
        nearest[index] = { from: next, at };
      }
    }
  }
  return lines;
}
