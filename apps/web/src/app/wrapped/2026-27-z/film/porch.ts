import type { Field } from "./field";
import { ALONG, heightAt } from "./field";
import type { Point } from "./lines";
import { mix, smooth } from "./math";

/** The two steps before our door and the floor behind it: how high, and where in the yard each begins. */
const FLOORS = [
  { from: -5.1, high: 0.5 },
  { from: -6.4, high: 0.32 },
  { from: -6.8, high: 0.16 },
] as const;
/** The middle of the door, metres to the right of the middle of the house; and how far to its sides there are stairs. */
export const DOOR = 0.45;
const WIDE = 0.9;
/** Boots are made to sink so deep into the snow: on stone they do not. */
const SINKS = 0.035;
/** Metres along the yard of the last steps: on the lower stair, twice before the door, and behind it. */
export const STAIRS = [-6.6, -6.05, -5.5, -4.95, -4.3] as const;
/** Where the last step in the snow is made. */
export const FOOT = -7.25;

type Place = Pick<Field, "lane" | "relief" | "house">;

/** To the right of the middle of the house, and along the lane from there. */
export const yardOf = (house: Point, [x, y]: Point): Point => {
  const [dx, dy] = [x - house[0], y - house[1]];
  return [dx * ALONG[1] - dy * ALONG[0], dx * ALONG[0] + dy * ALONG[1]];
};
const onStairs = ([across, along]: Point) =>
  Math.abs(across - DOOR) < WIDE && along > -8 && along < -2;

/** The ground under a boot: the snow, a stair or the floor. */
export const groundAt = (field: Place, point: Point): number => {
  const snow = heightAt(field, point);
  const yard = yardOf(field.house, point);
  const floor = onStairs(yard)
    ? FLOORS.find(({ from }) => yard[1] >= from)
    : undefined;
  return floor === undefined ? snow : Math.max(snow, floor.high + SINKS);
};

/** The same for a body on its way up: it rises evenly from one stair to the next. */
export const climbAt = (field: Place, point: Point): number => {
  const snow = heightAt(field, point);
  const yard = yardOf(field.house, point);
  if (!onStairs(yard)) {
    return snow;
  }
  const [, along] = yard;
  const up =
    mix(0, 0.32, smooth(-7.1, -5.9, along)) + 0.18 * smooth(-5.6, -4.8, along);
  return Math.max(snow, up + SINKS * smooth(-7.1, -6.6, along));
};
