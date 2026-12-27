import type { Vec3 } from "./math";
import { clamp, mix, mix3, smooth } from "./math";

export interface Light {
  /** Where the light comes from. */
  light: Vec3;
  /** What the sun or the moon gives, and what the sky. */
  source: Vec3;
  sky: Vec3;
  horizon: Vec3;
  /** 0 by day, 1 at night: windows are lit. */
  night: number;
}

/** One moment of the day, as a photographer would expose it. */
interface Moment {
  hour: number;
  /** Flat snow in the light and in the shadow, as they look in the picture. */
  lit: Vec3;
  shade: Vec3;
}

/**
 * Where the light comes from on a field near Wrocław in winter, in degrees.
 * The camera looks a little east of south, where 90 is. At noon the sun
 * stands as high as in early February. It sets where a young moon already stands, so the
 * shadows stay and only their light changes.
 */
const WAY = [
  { hour: 0, from: 27, high: 10 },
  { hour: 4.6, from: 24, high: 9.5 },
  { hour: 5.9, from: 70, high: 9 },
  { hour: 6.9, from: 124, high: 7 },
  { hour: 7.6, from: 123, high: 4 },
  { hour: 8.3, from: 118, high: 6 },
  { hour: 9.3, from: 114, high: 13 },
  { hour: 10.1, from: 112, high: 18 },
  { hour: 11, from: 104, high: 20 },
  { hour: 12, from: 80, high: 20 },
  { hour: 12.6, from: 68, high: 19 },
  { hour: 14, from: 46, high: 14 },
  { hour: 14.7, from: 31, high: 9.2 },
  { hour: 15.3, from: 18, high: 6.8 },
  { hour: 15.75, from: 16, high: 5.4 },
  { hour: 16.35, from: 20, high: 7.4 },
  { hour: 17.2, from: 26, high: 9.6 },
  { hour: 24, from: 27, high: 10 },
];
/** Snow stays white in a low sun; only its last minutes are pink. */
const DAY: Moment[] = [
  { hour: 0, lit: [236, 221, 214], shade: [100, 126, 168] },
  { hour: 7, lit: [236, 221, 214], shade: [100, 126, 168] },
  { hour: 7.6, lit: [237, 224, 216], shade: [92, 123, 165] },
  { hour: 8.3, lit: [238, 231, 224], shade: [92, 126, 168] },
  { hour: 9.3, lit: [238, 235, 230], shade: [98, 131, 171] },
  { hour: 11, lit: [231, 231, 230], shade: [104, 136, 175] },
  { hour: 12.6, lit: [231, 231, 230], shade: [104, 136, 175] },
  { hour: 14, lit: [239, 236, 231], shade: [96, 129, 169] },
  { hour: 14.7, lit: [239, 235, 229], shade: [88, 121, 163] },
  { hour: 15.3, lit: [238, 228, 220], shade: [77, 108, 151] },
  { hour: 15.75, lit: [233, 216, 211], shade: [76, 100, 145] },
  { hour: 24, lit: [233, 216, 211], shade: [76, 100, 145] },
];
/**
 * A street photograph at night in fresh snow: everything is blue, silver where
 * the moon strikes, nearly black in the prints. Flat snow only catches a little.
 */
const NIGHT: Moment[] = [
  { hour: 0, lit: [105, 120, 152], shade: [7, 14, 40] },
  { hour: 5, lit: [105, 120, 152], shade: [7, 14, 40] },
  { hour: 6.7, lit: [118, 136, 172], shade: [52, 75, 124] },
  { hour: 12, lit: [118, 136, 172], shade: [52, 75, 124] },
  { hour: 15.7, lit: [107, 122, 158], shade: [38, 57, 104] },
  { hour: 17.2, lit: [105, 120, 152], shade: [7, 14, 40] },
  { hour: 24, lit: [105, 120, 152], shade: [7, 14, 40] },
];
/** Hours in which it gets light and dark. */
const DAWN = [6.6, 7.4] as const;
const DUSK = [15.6, 16.75] as const;
const ALBEDO: Vec3 = [0.905, 0.935, 0.962];

/** Light that the film in shaders.ts turns into this value, 0 to 255. */
export function exposed(value: number): number {
  const wanted = (value / 255) ** 2.2;
  let low = 0;
  let high = 0.954;
  for (let round = 0; round < 24; round++) {
    const x = (low + high) / 2;
    if (0.7 * x + 0.3 * x * x * (3 - 2 * x) < wanted) {
      low = x;
    } else {
      high = x;
    }
  }
  return -Math.log(1 - low / 0.955) / 1.32;
}

const developed = (colour: Vec3) =>
  colour.map((value, k) => exposed(value) / ALBEDO[k]) as Vec3;

const film = (moments: Moment[]) =>
  moments.map(({ hour, lit, shade }) => ({
    hour,
    values: [...developed(lit), ...developed(shade)],
  }));
const DAY_TABLE = film(DAY);
const NIGHT_TABLE = film(NIGHT);
const WAY_TABLE = WAY.map(({ hour, from, high }) => ({
  hour,
  values: [from, high],
}));
const FAR_DAY = developed([190, 206, 226]);
const FAR_NIGHT = developed([44, 60, 98]);

/** Averaged over a little while, so that nothing turns abruptly. */
function valuesAt(
  table: { hour: number; values: number[] }[],
  hour: number,
): number[] {
  const sum = table[0].values.map(() => 0);
  for (let k = -2; k <= 2; k++) {
    const at = (((hour + k * 0.12) % 24) + 24) % 24;
    let next = 1;
    while (table[next].hour < at) {
      next++;
    }
    const a = table[next - 1];
    const b = table[next];
    const share = (at - a.hour) / (b.hour - a.hour);
    for (const [c, value] of a.values.entries()) {
      sum[c] += (value + (b.values[c] - value) * share) / 5;
    }
  }
  return sum;
}

export function lightAt(hour: number): Light {
  const [from, high] = valuesAt(WAY_TABLE, hour);
  const angle = (from * Math.PI) / 180;
  const rise = (high * Math.PI) / 180;
  const clock = ((hour % 24) + 24) % 24;
  /** 0 by day, 1 when it is dark. */
  const gone = clamp(
    1 -
      clamp((clock - DAWN[0]) / (DAWN[1] - DAWN[0])) +
      clamp((clock - DUSK[0]) / (DUSK[1] - DUSK[0])),
  );
  // The moon takes over before the sun is gone.
  const sun = 1 - smooth(0.05, 0.5, gone);
  const moon = smooth(0.12, 0.73, gone);
  const [day, night] = [DAY_TABLE, NIGHT_TABLE].map((table) =>
    valuesAt(table, hour),
  );
  const three = [0, 1, 2] as const;
  return {
    light: [
      Math.cos(angle) * Math.cos(rise),
      Math.sin(angle) * Math.cos(rise),
      Math.sin(rise),
    ],
    source: three.map(
      (c) =>
        ((day[c] - day[c + 3]) * sun + (night[c] - night[c + 3]) * moon) /
        Math.sin(rise),
    ) as Vec3,
    sky: three.map((c) => mix(day[c + 3], night[c + 3], moon)) as Vec3,
    horizon: mix3(FAR_DAY, FAR_NIGHT, moon),
    night: moon,
  };
}

/** Under clouds the light has nearly no colour. */
const GREY: Vec3 = [0.95, 1, 1.07];

/** The same light when clouds take a part of the sun away and make the sky brighter; `grey` is how much of its blue they take. */
export function veiled(
  light: Light,
  sun: number,
  sky: number,
  grey = 0,
): Light {
  const even = (light.sky[0] + light.sky[1] + light.sky[2]) / 3;
  return {
    ...light,
    source: light.source.map((value) => value * sun) as Vec3,
    sky: light.sky.map(
      (value, k) => mix(value, even * GREY[k], grey) * sky,
    ) as Vec3,
  };
}

/** From one light to another; the sun goes the short way. */
export function between(a: Light, b: Light, share: number): Light {
  if (share <= 0 || share >= 1) {
    return share <= 0 ? a : b;
  }
  const way = mix3(a.light, b.light, share);
  const long = Math.hypot(...way);
  return {
    light: way.map((value) => value / long) as Vec3,
    source: mix3(a.source, b.source, share),
    sky: mix3(a.sky, b.sky, share),
    horizon: mix3(a.horizon, b.horizon, share),
    night: mix(a.night, b.night, share),
  };
}

/** The moon over the prints that count: where it stands, and how high when its light comes and at last. Degrees. */
const MOON = { from: 27, low: 6, high: 13 } as const;
const MOON_ANGLE = (MOON.from * Math.PI) / 180;
/** On the ground towards the moon. */
export const MOONWARDS = [Math.cos(MOON_ANGLE), Math.sin(MOON_ANGLE)] as const;

/** The way to the moon at so many degrees. */
const rises = (degrees: number): Vec3 => {
  const high = (degrees * Math.PI) / 180;
  return [
    MOONWARDS[0] * Math.cos(high),
    MOONWARDS[1] * Math.cos(high),
    Math.sin(high),
  ];
};

/** The same light from another height, just as bright on flat snow. */
function lifted(light: Light, z: number): Light {
  const [x, y] = light.light;
  const flat = Math.sqrt(1 - z * z) / Math.hypot(x, y);
  return {
    ...light,
    light: [x * flat, y * flat, z],
    source: light.source.map((value) => (value * light.light[2]) / z) as Vec3,
  };
}

/** So dark it is in the evening when there is neither sun nor moon: one goes down, and then the other comes up. */
const NEITHER = [0.8, 0.86] as const;
/** In the morning the light of the moon becomes that of the sun, without a moment between them: no shadow goes away. */
const FREES = [0.3, 0.95] as const;
export type Half = "evening" | "morning";
/** How much of the light is only where the moon has reached. */
export const moonIn = (dark: number, half: Half) =>
  half === "evening" ? smooth(...NEITHER, dark) : smooth(...FREES, dark);

/**
 * From that light of a day to the moon's night, `dark` from 0 to 1. Sun, sky and haze sink together, as evenly
 * as the eye sees it, like in one long exposure of a dusk. `up` is how far the moon has
 * come up. In the morning, and where nothing is chosen, one light only becomes the other.
 */
export function nightfall(
  now: Light,
  dark: number,
  up: number,
  half: Half = "evening",
): Light {
  const night = lightAt(20);
  // Whatever the colour of that hour: a sunset would only be one more step on the way.
  const noon = lightAt(12);
  const plain = (from: Vec3, white: Vec3) =>
    mix3(
      from,
      white.map((value) => (value * from[1]) / white[1]) as Vec3,
      smooth(0, 0.18, dark),
    );
  const day = {
    ...now,
    source: plain(now.source, noon.source),
    sky: plain(now.sky, noon.sky),
    horizon: plain(now.horizon, noon.horizon),
  };
  const fades = (from: Vec3, to: Vec3) =>
    from.map((value, k) => value ** (1 - dark) * to[k] ** dark) as Vec3;
  const sky = fades(day.sky, night.sky);
  const common = {
    sky,
    horizon: fades(day.horizon, night.horizon),
    night: dark,
  };
  const high = mix(MOON.low, MOON.high, up);
  const moon = lifted(
    { ...night, light: [...MOONWARDS, night.light[2]] },
    Math.sin((high * Math.PI) / 180),
  );
  const flat = ({ source, light }: Light) =>
    source.map((value) => value * light[2]) as Vec3;
  if (half === "morning") {
    const { light } = between(day, moon, smooth(0, 1, dark));
    return {
      ...common,
      light,
      source: fades(flat(day), flat(moon)).map(
        (value) => value / light[2],
      ) as Vec3,
    };
  }
  const [sunless, moonless] = NEITHER;
  if (dark < (sunless + moonless) / 2) {
    // The sun goes down where the moon will come up: the shadows only get longer, and stay there.
    const { light } = between(
      day,
      { ...day, light: rises(MOON.low) },
      smooth(0, sunless, dark),
    );
    const left = 1 - smooth(0.3, sunless, dark);
    return {
      ...common,
      light,
      source: flat(day).map(
        (value, k) => ((value * sky[k]) / (light[2] * day.sky[k])) * left,
      ) as Vec3,
    };
  }
  const shines = smooth(moonless, 1, dark);
  return {
    ...common,
    light: moon.light,
    source: moon.source.map((value) => value * shines) as Vec3,
  };
}
