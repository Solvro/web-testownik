import type { Semester } from "../story/semester";
import type { Half, Light } from "./light";
import { MOONWARDS, between, lightAt, moonIn, nightfall } from "./light";
import { clamp, mix, smooth } from "./math";
import type { Beats } from "./plan";
import type { Walk } from "./walk";

/** Seconds in which it gets dark and light again: long enough that nobody sees a cut. */
const DUSK = 2.4;
const DAWN = 2.8;
/** With less of a day than this between them, two nights are one. */
const SHORT_DAY = 2.5;
/** The hour at which the last sun of the film goes into its night. */
const EVENING = 15.7;

/** An edge that has passed all there is, metres. */
const EVERYWHERE = 1e4;

type Span = readonly [number, number];
/** The moon shines on the prints that count. */
interface Passing {
  id: "week" | "quiz" | "answers";
  /** When the moon goes behind something before it; null for the first one of a night, that begins in the dark. */
  hides: Span | null;
  /** When the moon shines on everything again; null when that waits for the day. */
  frees: Span | null;
  /** While the moon comes up, and its edge goes along the way. */
  when: Span;
  /** What the edge has not reached is dark: once in the film, for the first quiz. Otherwise the moon shines everywhere, and only the prints get brighter. */
  shades: boolean;
  /** The way of the edge of its light, metres towards the moon; null when all prints that count are lit at once. */
  way: {
    from: number;
    to: number;
    /** It stops at the end and does not go on over all the snow. */
    stays: boolean;
  } | null;
}
interface Night {
  dusk: Span;
  dawn: Span | null;
  passings: Passing[];
}

/** The edge of the moonlight is not straight; the same as in MOONLIT. */
const waveOf = (along: number) =>
  0.7 * Math.sin(along * 0.31 + 1) +
  0.4 * Math.sin(along * 0.83 + 2.2) +
  0.2 * Math.sin(along * 1.9);

/** The nights of the film, and which prints the moon shines on. */
export function nightsOf(
  walk: Walk,
  semester: Semester,
  { sections, lapse, spending, shining }: Beats,
  count: (time: number) => number,
  /** Metres towards the moon of the place in the picture that its light reaches first. */
  nearest: (time: number) => number,
) {
  const { count: prints, line, right, week } = walk;
  const sectionOf = (id: string) => sections.find((one) => one.id === id);
  /** Metres towards the moon at which its light reaches each print. */
  const places = Float32Array.from(
    { length: prints },
    (_, index) =>
      line[index * 3] * MOONWARDS[0] + line[index * 3 + 1] * MOONWARDS[1],
  );
  /** Metres in which the edge goes from dark to bright. */
  const soft = clamp(
    (Math.max(...places) - Math.min(...places)) * 0.08,
    0.6,
    5,
  );
  const reached = places.map(
    (place, index) =>
      place -
      soft *
        waveOf(
          (line[index * 3 + 1] * MOONWARDS[0] -
            line[index * 3] * MOONWARDS[1]) /
            soft,
        ),
  );
  const inOrder = reached.toSorted();
  const rightOnes = reached.filter((_, index) => right[index] > 0).toSorted();
  /** So many prints belong to the first quiz: as many as the moon reaches. */
  const shared = clamp(
    Math.round(
      (semester.quizzes.length === 0
        ? 1
        : semester.quizzes[0].seconds / Math.max(1, semester.minutes * 60)) *
        prints,
    ),
    1,
    prints,
  );

  const nights: Night[] = [];
  const record = lapse?.record ?? null;
  const [quiz, answered] = [sectionOf("quiz"), sectionOf("answers")];
  const tonight = (from: number): Night | undefined =>
    nights.findLast(({ dawn }) => dawn === null || dawn[1] > from - SHORT_DAY);
  if (record !== null && week !== null && week.to > week.from) {
    nights.push({
      dusk: [record[0] - DUSK * 0.75, record[0] + DUSK * 0.25],
      dawn: [record[2] - 0.2, record[2] - 0.2 + DAWN],
      passings: [
        {
          id: "week",
          hides: null,
          frees: [record[2] - 0.2, record[2] + 1],
          when: [record[0] + DUSK * 0.25 - 0.1, record[1] + 0.4],
          shades: false,
          way: null,
        },
      ],
    });
  }
  if (quiz !== undefined && spending !== null) {
    const dusk: Span = [spending[0] - DUSK, spending[0]];
    const same = tonight(dusk[0]);
    const passing: Passing = {
      id: "quiz",
      hides:
        same === undefined
          ? null
          : [
              Math.max(quiz.from - 0.5, same.passings.at(-1)?.frees?.[1] ?? 0),
              spending[0],
            ],
      frees: null,
      when: [spending[0] - 0.15, spending[1]],
      shades: true,
      way: {
        from: inOrder[0],
        to: inOrder[shared - 1] + (shared === prints ? soft : soft / 2),
        stays: true,
      },
    };
    const dawn: Span = [quiz.to - 0.5, quiz.to - 0.5 + DAWN];
    if (same === undefined) {
      nights.push({ dusk, dawn, passings: [passing] });
    } else {
      same.dawn = dawn;
      same.passings.push(passing);
    }
  }
  if (answered !== undefined && shining !== null) {
    nights.push({
      dusk: [shining[0] - 0.2 - DUSK, shining[0] - 0.2],
      dawn: null,
      passings: [
        {
          id: "answers",
          hides: null,
          frees: [answered.to - 0.2, answered.to + 1],
          when: [shining[0] - 0.35, shining[1]],
          shades: false,
          way: {
            from: inOrder[0],
            to: (inOrder.at(-1) ?? 0) + soft,
            stays: false,
          },
        },
      ],
    });
  } else {
    // Nothing is counted in it: it only gets dark, and the moon is there.
    const { from } = sectionOf("rank") ?? sectionOf("night") ?? sections[0];
    nights.push({
      dusk: [from + 0.2, from + 0.2 + DUSK],
      dawn: null,
      passings: [],
    });
  }

  const nightAt = (time: number) =>
    nights.findLast(({ dusk }) => time >= dusk[0]);
  const darkIn = ({ dusk, dawn }: Night, time: number) =>
    smooth(...dusk, time) * (dawn === null ? 1 : 1 - smooth(...dawn, time));
  /** Without an edge that brings the moonlight it is there before it gets dark, as it stays in the morning. */
  const halfOf = ({ dawn, passings }: Night, time: number): Half =>
    passings.at(0)?.shades !== true || (dawn !== null && time > dawn[0])
      ? "morning"
      : "evening";
  const passedOf = ({ when }: Passing, time: number) =>
    Math.max(0, (time - when[0]) / (when[1] - when[0]));
  /** The edge comes in from outside of the picture: `waveOf` reaches 1.3 times its softness ahead. */
  const begins = new Map(
    nights.flatMap(({ dusk, passings }) =>
      passings.map(({ id, way, when, hides, shades }) => {
        if (way === null) {
          return [id, 0] as const;
        }
        const { from, to } = way;
        if (!shades) {
          return [id, from - soft] as const;
        }
        // From when on it could be seen: the camera moves meanwhile.
        const first = hides?.[0] ?? mix(...dusk, 0.68);
        const seen = [0, 0.25, 0.5, 0.75, 1].map((share) =>
          nearest(mix(first, when[0], share)),
        );
        return [
          id,
          Math.min(from - soft - 0.12 * (to - from), ...seen) - 1.4 * soft,
        ] as const;
      }),
    ),
  );
  const edgeOf = (passing: Passing, time: number) => {
    if (passing.way === null) {
      return EVERYWHERE;
    }
    const { to, stays } = passing.way;
    const passed = passedOf(passing, time);
    const more = Math.max(0, passed - 1);
    const share = Math.min(1, passed);
    return mix(
      begins.get(passing.id) ?? 0,
      to,
      // Quicker where nothing is counted yet. Then it goes on over all the snow, or it slows down and stops there.
      stays
        ? 1 - (1 - share) ** 1.6
        : share + 0.4 * share * (1 - share) + 0.6 * more + more ** 2,
    );
  };
  const passingAt = (time: number) => {
    const night = nightAt(time);
    const passing =
      night?.passings.findLast(
        ({ hides }) => hides === null || time >= hides[0],
      ) ?? null;
    return night === undefined || passing === null ? null : { night, passing };
  };
  /** How far only what the edge has passed is lit, 0 to 1. */
  const chosenAt = (time: number) => {
    const now = passingAt(time);
    if (now === null) {
      return 0;
    }
    const { hides, frees } = now.passing;
    return (
      Math.min(
        moonIn(darkIn(now.night, time), halfOf(now.night, time)),
        hides === null ? 1 : smooth(...hides, time),
      ) * (frees === null ? 1 : 1 - smooth(...frees, time))
    );
  };
  /** So many of them have at least half of the light. */
  const passedBy = (sorted: Float32Array, id: Passing["id"], time: number) => {
    const passing = nights
      .flatMap(({ passings }) => passings)
      .find((one) => one.id === id);
    if (passing === undefined) {
      return 0;
    }
    const at = edgeOf(passing, time) - soft / 2 + 1e-3;
    return sorted.findLastIndex((place) => place <= at) + 1;
  };

  const lights = new Float32Array(prints);
  return {
    chosenAt,
    edgeAt: (time: number): [number, number, number, number] => {
      const now = passingAt(time);
      return [
        ...MOONWARDS,
        now === null
          ? -1e4
          : now.passing.shades
            ? edgeOf(now.passing, time)
            : EVERYWHERE,
        soft,
      ];
    },
    /** How much of the moon is in each print; null when nothing is chosen. */
    lightsAt: (time: number): Float32Array | null => {
      const [now, chosen] = [passingAt(time), chosenAt(time)];
      if (now === null || chosen <= 0) {
        return null;
      }
      const { id } = now.passing;
      const at = edgeOf(now.passing, time);
      const made = count(time);
      for (let index = 0; index < prints; index++) {
        const counts =
          id === "quiz" ||
          (id === "answers"
            ? right[index] > 0
            : week !== null &&
              index >= week.from &&
              index < week.to &&
              index < made);
        lights[index] = counts
          ? chosen * smooth(0, soft, at - reached[index])
          : 0;
      }
      return lights;
    },
    /** How much of the first quiz the moon has reached, 0 to 1. */
    sharedAt: (time: number) =>
      Math.min(1, passedBy(inOrder, "quiz", time) / shared),
    /** And of the right answers. */
    rightAt: (time: number) =>
      passedBy(rightOnes, "answers", time) / Math.max(1, rightOnes.length),
    /** The light of that hour, or of the night that has come instead. */
    lightOf: (time: number, hour: number, day: Light): Light => {
      const night = nightAt(time);
      const dark = night === undefined ? 0 : darkIn(night, time);
      if (night === undefined || dark <= 0) {
        return day;
      }
      const first = night.passings.at(0);
      const [, darkAt] = night.dusk;
      const [up, frees] =
        first === undefined
          ? [0.5, [darkAt, darkAt + 1.5] as const]
          : [1 - Math.exp(-2 * passedOf(first, time)), first.frees];
      const half = halfOf(night, time);
      if (night.dawn !== null) {
        return nightfall(day, dark, up, half);
      }
      // The last night goes on by the clock when the moon shines on everything.
      return between(
        nightfall(lightAt(Math.min(hour, EVENING)), dark, up, half),
        day,
        frees === null ? 0 : smooth(...frees, time),
      );
    },
  };
}
