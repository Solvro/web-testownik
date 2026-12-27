import { OPENINGS } from "../film/opening";

/** A media query with a share of width and height. */
const ratio = (edge: "min" | "max", share: number) =>
  `(${edge}-aspect-ratio: ${Math.round(share * 1000).toString()}/1000)`;

/** Pictures of the first moment of the film: one for every shape of window, and when each is the right one. */
export const STILLS = OPENINGS.map(({ name, upTo }, index) => ({
  src: `/images/wrapped/opening-${name}.webp`,
  media: [
    // Where one ends the next begins; exactly there the first of the two is taken, as in the film.
    ...(index === 0 ? [] : [ratio("min", OPENINGS[index - 1].upTo)]),
    ...(upTo === Infinity ? [] : [ratio("max", upTo)]),
  ].join(" and "),
}));
