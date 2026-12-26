const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

const SCREEN = `${HEAD}
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const TAU = "6.28318530718";

/** How far ahead an inner star runs. A straight line over the log of radius. */
const SHEAR = `
float shear(float r) { return 2.3 * log(1.0 / (r + 0.06)); }
`;

/**
 * Where a star is at a time. No tweens: every change is the answer of a body
 * on a spring of gravity that starts at rest. It overshoots, swings and
 * settles, faster near the centre than at the rim.
 */
const MOTION = `
layout(location = 0) in vec4 aSky;   // away from the pole star, hour angle, the same when the galaxy opens (below 0 in the record week), from its hour to an even sky
layout(location = 1) in vec4 aDisc;  // radius in the spiral, angle, radius when right and wrong have parted, rays of the lens
layout(location = 2) in vec4 aLight; // height in the disc, height when parted, flux, temperature
layout(location = 3) in vec4 aSeed;  // birth, two seeds, right or wrong
layout(location = 4) in vec4 aMark;  // place in its figure, 1 if it has one, how bright it is there
uniform vec4 uAct;       // gather, split, join, back
uniform vec3 uLate;      // when the figures begin, when they are over, when the galaxy gathers again
uniform float uPeak;
uniform vec3 uPole;
uniform vec3 uPoleUp;
uniform vec3 uPoleSide;
uniform mat3 uChart;     // what the figures hang on
uniform vec3 uFigure[2]; // wrong and right: middle and size
${SHEAR}
float swing(float x, float w, float damp) {
  if (x <= 0.0) return 0.0;
  float free = w * sqrt(1.0 - damp * damp);
  return 1.0 - exp(-damp * w * x) * (cos(free * x) + damp * w / free * sin(free * x));
}
// Nobody sees it move from one sky to the other: until then it is in the galaxy.
vec3 onSky(float hour, float t) {
  float away = mix(aSky.x, abs(aSky.z), aSky.z == 0.0 ? 0.0 : smoothstep(uAct.y + 2.0, uAct.w - 0.4, t));
  return 2.4 * (cos(away) * uPole + sin(away) * (cos(hour) * uPoleUp + sin(hour) * uPoleSide));
}
// How far a star is on its way from the galaxy back to the sky. The rim goes
// first and the core last, so that no hole opens in the middle.
float homeward(float t) {
  return t > uLate.z ? 1.0 : swing(t - uAct.w - 0.8 * aSeed.z - 0.8 * (1.0 - aDisc.x), 1.9, 0.84);
}
float gApart;  // 1 while right and wrong hang apart
float gDisc;   // 1 while it belongs to the galaxy
float gMark;   // 1 while it stands in a figure
float gRadius; // in the disc
vec3 place(vec4 now, vec2 turned, mat3 axes, vec3 center, vec3 apart) { // time, wind, pattern, arms
  gApart = 0.0;
  gDisc = 0.0;
  gMark = 0.0;
  gRadius = aDisc.x;
  float t = now.x;
  vec3 sky = onSky(aSky.y + aSky.w * (1.0 - turned.y) + turned.x, t);
  vec3 at = sky;
  bool again = t > uLate.z;
  float inner = 1.0 - aDisc.x;
  float x = max(again ? t - uLate.z - 0.8 * aSeed.z : t - uAct.x - 0.3 * aSeed.z, 0.0);
  float home = again ? 0.0 : homeward(t);
  if (x > 0.0 && home < 0.9999) {
    float lift = 0.0;
    if (!again && t > uAct.y) {
      // Each half goes as one flat disc, its rim hardly later than its middle.
      float late = 0.25 * aDisc.x + 0.25 * aSeed.y;
      lift = swing(t - uAct.y - late, 1.5 + 0.3 * inner, 0.66)
        * (1.0 - swing(t - uAct.z - late, 1.55 + 0.3 * inner, 0.6));
    }
    gApart = clamp(lift, 0.0, 1.0);
    float r = mix(aDisc.x, aDisc.z, gApart);
    float height = mix(aLight.x, aLight.y, gApart);
    float angle = aDisc.y;
    angle -= 0.5 * now.w * sin(2.0 * (angle - uPeak));
    angle += now.z + shear(r) * now.y;
    // No orbit is a circle: each star keeps swinging around its place.
    // In the core the orbits are the wildest, so it stays round.
    float swingPhase = t * (0.75 / (r + 0.4)) + ${TAU} * aSeed.y;
    float wide = 0.006 + 0.016 * r + 0.075 * (0.3 + 0.7 * aSeed.z) * (1.0 - aSeed.w) * (1.0 - smoothstep(0.16, 0.34, r));
    angle -= 1.4 * wide / (r + 0.05) * sin(swingPhase);
    r += wide * cos(swingPhase);
    gRadius = r;
    vec3 disc = vec3(sin(angle) * r, height, -cos(angle) * r);

    // The sky lets go. What is near falls sooner; it falls faster as it closes in.
    vec3 first = (sky - center) * axes;
    x = x * x / (x + 1.5);
    float w = (1.45 + 0.85 * inner) * inversesqrt(length(first) / 2.6);
    // The second time they know the way: first into the plane of the disc, then in.
    float left = 1.0 - swing(x, w, again ? 0.86 : 0.56);
    float above = 1.0 - swing(x, (again ? 2.3 : 1.55) * w, again ? 0.95 : 0.30);
    float spin = (again ? 1.5 + 0.9 * inner : 2.1 + 1.5 * inner) * (1.0 - exp(-0.42 * w * w * x * x));
    vec3 from = vec3(cos(spin) * first.x - sin(spin) * first.z, first.y, sin(spin) * first.x + cos(spin) * first.z);
    vec3 keep = vec3(left, above, left);
    vec3 hangs = axes * (from * keep + disc * (1.0 - keep));
    if (lift != 0.0) {
      // Both are seen from the same height: each one turns a little to the eye.
      float side = lift * (aSeed.w > 0.5 ? 1.0 : -1.0);
      vec3 pivot = normalize(cross(center, apart));
      float lean = 0.2 * side;
      hangs = hangs * cos(lean) + cross(pivot, hangs) * sin(lean) + pivot * dot(pivot, hangs) * (1.0 - cos(lean));
      hangs += apart * side;
    }
    at = mix(hangs + center, sky, home);
    gDisc = clamp(1.0 - left, 0.0, 1.0) * clamp(1.0 - home, 0.0, 1.0);
  }
  if (aMark.z > 0.5) {
    float y = t - uLate.x - 0.4 * aSeed.y;
    vec3 figure = uFigure[aSeed.w > 0.5 ? 1 : 0];
    gMark = swing(y, 2.7, 0.9) * (1.0 - swing(t - uLate.y - 0.6 * aSeed.z, 1.7, 0.9));
    at = mix(at, uChart * normalize(vec3(figure.xy + aMark.xy * figure.z, -1.0)) * 2.4, gMark);
  }
  return at;
}
`;

/** Around words the stars are faint. */
export const MAX_WORDS = 5;
const CALM = `
uniform vec4 uWords[${MAX_WORDS.toString()}]; // middle and half the size, in half heights
uniform float uSpoken[${MAX_WORDS.toString()}];
float calm(vec2 p, float least) {
  float light = 1.0;
  for (int i = 0; i < ${MAX_WORDS.toString()}; i++) {
    vec2 off = max(abs(p - uWords[i].xy) - uWords[i].zw, 0.0) / 0.085;
    light *= 1.0 - (1.0 - least) * uSpoken[i] * exp(-dot(off, off));
  }
  return light;
}
`;

const TINT = `
vec3 blackBody(float k) { // linear, luminance 1
  float t = k / 100.0;
  vec3 c = t <= 66.0
    ? vec3(1.0, (99.47 * log(t) - 161.12) / 255.0, (138.52 * log(max(t - 10.0, 1.0)) - 305.04) / 255.0)
    : vec3(329.7 * pow(t - 60.0, -0.1332) / 255.0, 288.12 * pow(t - 60.0, -0.0755) / 255.0, 1.0);
  c = pow(clamp(c, 0.0, 1.0), vec3(2.2));
  return c / dot(c, vec3(0.2126, 0.7152, 0.0722));
}
`;

/** A star is a point seen through one lens, smeared by the shutter. */
export const STARS = {
  vertex: `${HEAD}${MOTION}${TINT}${CALM}
uniform mat4 uNow;
uniform mat4 uThen;
uniform vec4 uTime;
uniform vec4 uBefore;
uniform vec2 uHalf;   // half the picture in pixels
uniform float uPixel; // pixels per 1/844 of the height
uniform float uGain;
uniform vec3 uTerm;   // share of the term whose stars are out, how long one takes, its flash
uniform vec2 uTwinkle; // strength, clock
uniform float uWing;     // how far the lens spreads bright light, in 1/844 of the height
uniform vec2 uKind;   // wrong and right ones, brighter or fainter
uniform vec3 uFocus;  // the stars of the figures, all others while they are shown, how much larger the first are
uniform float uRecord; // how strongly the record week shines
uniform mat3 uDiscNow;
uniform mat3 uDiscThen;
uniform vec3 uHangNow;
uniform vec3 uHangThen;
uniform vec3 uApartNow;
uniform vec3 uApartThen;
uniform vec4 uTurned; // the sky, and how far the hours are sorted: now and before
out vec2 vPlace;
flat out vec3 vColor;
flat out vec4 vShape; // half the smear, its direction, the wings
flat out vec3 vCore;  // width and height of the core, its rays
void main() {
  vec4 b = uThen * vec4(place(uBefore, uTurned.zw, uDiscThen, uHangThen, uApartThen), 1.0);
  vec4 a = uNow * vec4(place(uTime, uTurned.xy, uDiscNow, uHangNow, uApartNow), 1.0);
  float mark = clamp(gMark, 0.0, 1.0);
  float age = (uTerm.x - aSeed.x) / uTerm.y;
  float born = smoothstep(0.0, 1.0, age);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (a.w < 0.02 || b.w < 0.02 || born <= 0.0) return;
  vec2 head = a.xy / a.w * uHalf;
  vec2 tail = b.xy / b.w * uHalf;
  vec2 move = head - tail;
  float len = length(move);
  vec2 way = len > 0.01 ? move / len : vec2(1.0, 0.0);
  len = min(len, 110.0 * uPixel);
  float near = 2.4 / a.w;
  float flux = aLight.z * min(near * near, 9.0) * smoothstep(0.02, 0.12, a.w) * mix(uKind.x, uKind.y, aSeed.w);
  flux *= 1.0 + 9.0 * uRecord * (aSky.z < 0.0 ? 1.0 : 0.0);
  flux *= mix(calm(head / uHalf.y, 0.08), 1.0, mark);
  flux = mix(flux * uFocus.y, uFocus.x * aMark.w * (0.85 + 0.3 * aSeed.z), mark);
  float shake = sin(uTwinkle.y * (5.0 + 9.0 * aSeed.y) + 40.0 * aSeed.z) * sin(uTwinkle.y * (3.1 + 5.0 * aSeed.z) + 90.0 * aSeed.y);
  flux *= 1.0 + uTwinkle.x * shake;
  // A star that has just come out is a little brighter: the eye jumps to it.
  flux *= born * (1.0 + uTerm.z * exp(-pow((age - 0.85) / 0.85, 2.0)));
  float light = flux * uGain;
  float smear = 2.5066 * 0.56 * uPixel / (2.5066 * 0.56 * uPixel + len);
  // A brighter star is a wider one, not a whiter one: it keeps its colour.
  float grow = clamp(pow(light * smear / 1.6, 0.24), 1.0, 3.2);
  float sigma = 0.56 * uPixel * grow * (1.0 + uFocus.z * mark * step(0.5, aMark.w));
  // Only a handful shows the rays of the lens.
  float rays = mix(aDisc.w, 0.3 * aSeed.y * step(0.5, aMark.w), mark);
  float wings = light * smear * 5.0 * rays;
  if (light * smear < 0.0015) return;
  float reach = max(3.2 * sigma, uPixel * min(uWing, 1.1 * pow(max(wings, 0.0001) * 5.0, 0.5) * uWing / 62.0));
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 at = way * corner.x * (reach + 0.5 * len) + vec2(-way.y, way.x) * corner.y * reach;
  vPlace = at;
  vec3 tint = blackBody(aLight.w);
  vColor = max(mix(vec3(1.0), tint, 1.35), 0.0);
  vShape = vec4(0.5 * len, way, reach);
  vCore = vec3(sigma, light * smear, rays);
  vec2 middle = head - way * 0.5 * len;
  gl_Position = vec4((middle + at) / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
in vec2 vPlace;
flat in vec3 vColor;
flat in vec4 vShape;
flat in vec3 vCore;
uniform sampler2D uLens;
uniform float uPixel;
uniform float uWing;
out vec4 color;
void main() {
  float along = dot(vPlace, vShape.yz);
  float across = dot(vPlace, vec2(-vShape.z, vShape.y));
  along -= clamp(along, -vShape.x, vShape.x);
  float d2 = along * along + across * across;
  vec3 light = vec3(min(vCore.y, 2.6) * exp(-0.5 * d2 / (vCore.x * vCore.x)));
  if (vCore.z > 0.0 && vShape.w > 5.0 * uPixel) {
    vec2 p = vPlace / (uWing * uPixel) * 0.5 + 0.5;
    vec3 wing = textureLod(uLens, p, 0.0).rgb;
    light += 5.0 * vCore.y * vCore.z * step(0.004, wing) * exp2((wing - 1.0) * 24.0) * smoothstep(1.0, 0.7, sqrt(d2) / vShape.w);
  }
  color = vec4(vColor * light, 0.0);
}`,
};

/** How many pieces an arc has. */
export const ARC_STEPS = 20;

/** While the sky turns, the shutter stays open: every star draws its arc. */
export const TRAILS = {
  vertex: `${HEAD}${MOTION}${TINT}${CALM}
uniform mat4 uNow;
uniform vec2 uHalf;
uniform float uPixel;
uniform float uTime;
uniform float uGain;
uniform vec2 uPast[${(ARC_STEPS + 1).toString()}]; // how far the sky had turned and its hours were sorted, from now backwards
out float vAcross;
out vec3 vColor;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float home = homeward(uTime);
  if (home < 0.8 || aMark.z > 0.5) return;
  int step_ = gl_VertexID >> 1;
  float ago = float(step_) / ${ARC_STEPS.toFixed(1)};
  float hour = aSky.y + aSky.w * (1.0 - uPast[step_].y) + uPast[step_].x;
  vec4 a = uNow * vec4(onSky(hour, uTime), 1.0);
  vec4 b = uNow * vec4(onSky(hour + 0.01, uTime), 1.0);
  if (a.w < 0.02 || b.w < 0.02) return;
  vec2 at = a.xy / a.w * uHalf;
  vec2 way = normalize(b.xy / b.w * uHalf - at);
  float light = aLight.z * uGain * smoothstep(0.8, 0.99, home) * pow(1.0 - ago, 1.3) * calm(at / uHalf.y, 0.0);
  // Bright ones draw a thicker line, not a white one.
  float wide = uPixel * 0.52 * clamp(pow(light / 0.3, 0.3), 1.0, 2.4);
  vAcross = float((gl_VertexID & 1) * 2 - 1) * 2.4;
  vColor = max(mix(vec3(1.0), blackBody(aLight.w), 1.35), 0.0) * min(light, 0.8);
  gl_Position = vec4((at + vec2(-way.y, way.x) * vAcross * wide) / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
in float vAcross;
in vec3 vColor;
out vec4 color;
void main() {
  color = vec4(vColor * exp(-0.5 * vAcross * vAcross), 0.0);
}`,
};

/** Thin lines from star to star, as on an old chart of the sky. */
export const LINES = {
  vertex: `${HEAD}
layout(location = 0) in vec4 aEnds;
layout(location = 1) in vec4 aMore; // right or wrong, when it is drawn, how long that takes
uniform mat4 uNow;
uniform mat3 uChart;
uniform vec3 uFigure[2];
uniform vec2 uHalf;
uniform float uPixel;
uniform float uDrawn;
out vec2 vPlace;
flat out vec2 vSize;
flat out vec3 vColor;
void main() {
  vec3 figure = uFigure[aMore.x > 0.5 ? 1 : 0];
  vec4 a = uNow * vec4(uChart * vec3(figure.xy + aEnds.xy * figure.z, -1.0), 1.0);
  vec4 b = uNow * vec4(uChart * vec3(figure.xy + aEnds.zw * figure.z, -1.0), 1.0);
  vec2 from = a.xy / a.w * uHalf;
  vec2 to = b.xy / b.w * uHalf;
  vec2 way = normalize(to - from);
  // The line leaves the star alone.
  float gap = min(9.0 * uPixel, 0.22 * length(to - from));
  from += way * gap;
  to -= way * gap;
  to = mix(from, to, clamp((uDrawn - aMore.y) / aMore.z, 0.0, 1.0));
  float len = length(to - from);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (len < 0.5) return;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float wide = 1.6 * uPixel;
  vPlace = vec2(corner.x * len, (corner.y * 2.0 - 1.0) * wide);
  vSize = vec2(len, 0.5 * uPixel);
  vColor = aMore.x > 0.5 ? vec3(0.72, 0.88, 1.25) : vec3(1.35, 0.62, 0.16);
  gl_Position = vec4((from + way * vPlace.x + vec2(-way.y, way.x) * vPlace.y) / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
in vec2 vPlace;
flat in vec2 vSize;
flat in vec3 vColor;
uniform float uGain;
out vec4 color;
void main() {
  float d = vPlace.y / vSize.y;
  color = vec4(vColor * uGain * exp(-0.5 * d * d), 0.0);
}`,
};

/**
 * The light too faint to be told apart as stars. It hangs on the same stars
 * and is drawn out along the way each of them takes, so what streams is
 * combed into threads.
 */
export const HAZE = {
  vertex: `${HEAD}${MOTION}${TINT}${CALM}
uniform mat4 uNow;
uniform vec4 uTime;
uniform vec4 uEarlier;
uniform vec2 uHalf;
uniform float uSize;
uniform float uGain;
uniform mat3 uDiscNow;
uniform mat3 uDiscThen;
uniform vec3 uHangNow;
uniform vec3 uHangThen;
uniform vec3 uApartNow;
uniform vec3 uApartThen;
uniform vec4 uTurned;
uniform vec2 uGlow; // the light between the stars of the record week, and of the galaxy
out vec2 vPlace;
flat out float vEnd;
flat out vec3 vColor;
void main() {
  vec4 b = uNow * vec4(place(uEarlier, uTurned.zw, uDiscThen, uHangThen, uApartThen), 1.0);
  vec4 a = uNow * vec4(place(uTime, uTurned.xy, uDiscNow, uHangNow, uApartNow), 1.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (a.w < 0.06 || b.w < 0.06) return;
  // Towards the rim stars are rare: their light is wider and thins out.
  float wide = mix(0.26, 0.055 + 0.13 * gRadius, gDisc) + 0.07 * aSeed.y * aSeed.y;
  float size = min(wide * uSize / a.w, uHalf.y * 0.21);
  vec2 head = a.xy / a.w * uHalf;
  vec2 move = head - b.xy / b.w * uHalf;
  float len = length(move);
  vec2 way = len > 0.01 ? move / len : vec2(1.0, 0.0);
  len = min(len, uHalf.y * 0.55);
  float fast = len / size;
  float thin = max(size / (1.0 + 3.4 * fast), min(size, 1.3));
  float half_ = thin + 0.5 * len;
  // The same light on a larger patch is fainter.
  float spread = 0.0062 / (wide * wide) * max(1.25 - gRadius, 0.1) * size * size / (thin * half_);
  spread *= mix(1.0, 0.55, smoothstep(0.3, 2.0, fast));
  vec3 tint = aSeed.w > 0.5 ? vec3(0.62, 0.95, 1.75) : vec3(1.75, 0.86, 0.30);
  float dim = mix(aSky.z < 0.0 ? uGlow.x : 0.0, uGlow.y, gDisc) * (1.0 - clamp(gMark, 0.0, 1.0));
  dim *= calm(head / uHalf.y, 0.25);
  if (dim <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vColor = tint * uGain * dim * spread * smoothstep(0.25, 1.3, a.w);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vEnd = half_ / thin;
  vPlace = corner * vec2(vEnd, 1.0);
  vec2 at = way * corner.x * half_ + vec2(-way.y, way.x) * corner.y * thin;
  gl_Position = vec4((head - way * 0.5 * len + at) / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
in vec2 vPlace;
flat in float vEnd;
flat in vec3 vColor;
out vec4 color;
void main() {
  vec2 p = vPlace;
  // Round when still, and soft towards both ends when drawn out.
  float along = p.x / vEnd;
  float still = max(0.0, 1.0 - dot(p, p));
  float drawn = max(0.0, 1.0 - p.y * p.y) * max(0.0, 1.0 - along * along);
  float fall = mix(still, drawn, smoothstep(1.0, 1.6, vEnd));
  color = vec4(vColor * fall * fall * fall, 0.0);
}`,
};

/** Seamless clouds and threads, drawn once. Repeats in both directions. */
export const NOISE = {
  vertex: SCREEN,
  fragment: `${HEAD}
uniform float uSize;
out vec4 color;
float hash(vec2 p, float seed) {
  vec3 q = fract(vec3(p.xyx) * 0.1031 + seed * 0.137);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p, float period, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, period);
  vec2 b = mod(i + 1.0, period);
  return mix(mix(hash(a, seed), hash(vec2(b.x, a.y), seed), f.x),
    mix(hash(vec2(a.x, b.y), seed), hash(b, seed), f.x), f.y);
}
float cloud(vec2 p, float period, float seed) {
  float sum = 0.0, size = 0.5;
  for (int octave = 0; octave < 6; octave++) {
    sum += size * noise(p * period, period, seed + float(octave) * 3.7);
    size *= 0.55;
    period *= 2.0;
  }
  return sum;
}
float threads(vec2 p, float period, float seed) {
  float sum = 0.0, size = 0.6, last = 1.0;
  for (int octave = 0; octave < 6; octave++) {
    float n = 1.0 - abs(2.0 * noise(p * period, period, seed + float(octave) * 5.1) - 1.0);
    n *= n;
    sum += size * n * last;
    last = clamp(n * 1.6, 0.0, 1.0);
    size *= 0.56;
    period *= 2.0;
  }
  return sum;
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize;
  vec2 bend = vec2(cloud(p, 4.0, 1.0), cloud(p, 4.0, 11.0)) - 0.49;
  color = vec4(cloud(p + bend * 0.12, 5.0, 23.0), threads(p + bend * 0.22, 5.0, 37.0), threads(p + bend * 0.1, 11.0, 51.0), cloud(p, 32.0, 71.0));
}`,
};

/** The same night above the modelled town, so that both fit together. */
const NIGHT = `
vec3 night(vec3 dir) {
  float away = acos(clamp(dot(dir, vec3(0.28526, 0.95088, 0.12361)), -1.0, 1.0));
  away = sqrt(away * away + 0.05) - 0.04; // no spot where the glow is centred
  return vec3(0.17, 0.235, 0.36) + exp(-away / 0.42) * vec3(1.25, 1.12, 1.05);
}
`;

/** Snowy air under the lamp: light scattered towards the eye, below the shade. */
export const AIR = {
  vertex: SCREEN,
  fragment: `${HEAD}
uniform vec2 uResolution;
uniform mat3 uRay;
uniform vec2 uSpread;
uniform vec3 uLamp;
uniform vec3 uLampLight;
out vec4 color;
void main() {
  vec2 ndc = gl_FragCoord.xy / uResolution * 2.0 - 1.0;
  vec3 dir = normalize(uRay * vec3(ndc * uSpread, -1.0));
  float along = dot(uLamp, dir);
  float off = max(length(uLamp - dir * along), 0.03);
  float end = dir.z < -0.02 ? -0.3 / dir.z : 40.0;
  float from = atan(-along / off);
  float to = atan((end - along) / off);
  // Equal steps of the angle seen from the lamp: the inverse square is exact.
  float sum = 0.0;
  for (int i = 0; i < 22; i++) {
    float s = along + off * tan(mix(from, to, (float(i) + 0.5) / 22.0));
    vec3 ray = dir * s - uLamp;
    vec3 way = ray / max(length(ray), 0.001);
    float below = -way.z;
    // The shade cuts the light; most of it goes straight down.
    float cone = smoothstep(0.10, 0.42, below) * (0.35 + 0.65 * below * below);
    float against = 0.5 - 0.5 * dot(way, dir);
    sum += cone * (0.45 + 1.9 * against * against * against);
  }
  color = vec4(uLampLight * sum * max(to - from, 0.0) / (22.0 * off), 0.0);
}`,
};

/** How many windows can be lit at the end. */
export const MAX_WINDOWS = 60;

/**
 * The town, the houses beside the eye and the lamp are photographs of a
 * modelled street, each in the light of the night sky and of its lamps. From
 * higher up, what stands around sinks, as if it stood on a cylinder.
 */
export const STREET = {
  vertex: SCREEN,
  fragment: `${HEAD}
uniform vec2 uResolution;
uniform mat3 uRay;      // from the picture to the street: right, along, up
uniform vec2 uSpread;
uniform mat3 uPlate;    // from the street to the picture of the plates
uniform sampler2D uTown;
uniform sampler2D uTownFront;   // the houses of the first row
uniform sampler2D uTownAlley;   // warm light: the town above, the first row below it
uniform sampler2D uTownStar;    // how the snow lies towards the stars of the record week
uniform sampler2D uTownWindows; // the same, three groups side by side, only the middle of the town
uniform sampler2D uTownWho;   // whose window lights a place, in each group
uniform sampler2D uSide;
uniform sampler2D uNear;
uniform sampler2D uSideLamp;
uniform sampler2D uNearLamp;
uniform sampler2D uNoise;
uniform vec4 uWindows[${MAX_WINDOWS.toString()}];
uniform float uHeight;
uniform float uLevel;   // of detail
uniform vec3 uLampShown;
uniform float uSky;
uniform vec3 uFlood;  // the light of the stars on the snow
uniform vec3 uEmbers; // the same from the stars just above the highest roofs
uniform float uAlley;
uniform float uBeside; // the lamp and the tree
out vec4 color;
${NIGHT}
float gAbove; // near 1 where a plate would have to show what was overhead
vec2 plate(vec3 dir, float away) {
  float flat_ = max(length(dir.xy), 0.0001);
  vec3 to = vec3(dir.xy / flat_ * away, dir.z / flat_ * away + uHeight);
  gAbove = to.z / length(to);
  vec3 seen = uPlate * to;
  return seen.z <= 0.0 ? vec2(-1.0) : vec2(0.5, -0.5) * seen.xy / seen.z + 0.5;
}
bool inside(vec2 p) { return all(greaterThan(p, vec2(0.0))) && all(lessThan(p, vec2(1.0))); }
vec3 windows(vec2 p, int group, float row) {
  p.x = (p.x - 0.29) / 0.44;
  if (p.x <= 0.0 || p.x >= 1.0) return vec3(0.0);
  int who = int(texelFetch(uTownWho, ivec2(p * vec2(textureSize(uTownWho, 0))), 0)[group] * 255.0 + 0.5);
  if (who >= ${MAX_WINDOWS.toString()} || uWindows[who].a == 0.0) return vec3(0.0);
  float light = textureLod(uTownWindows, vec2((clamp(p.x, 0.004, 0.996) + float(group)) / 3.0, (clamp(p.y, 0.003, 0.997) + row) * 0.5), uLevel).r;
  light *= light;
  return uWindows[who].rgb * uWindows[who].a * (light * 4.0 / (1.0 + 3.0 * light));
}
void main() {
  vec2 ndc = gl_FragCoord.xy / uResolution * 2.0 - 1.0;
  vec3 dir = normalize(uRay * vec3(ndc * uSpread, -1.0));
  vec3 sky = uSky * vec3(0.88, 0.96, 1.10);
  vec3 light = night(dir) * sky;
  vec3 embers = uEmbers * smoothstep(0.08, 0.5, dir.z);
  vec3 floods = sky + uFlood + embers;
  // Below the pictures lies only dark snow. From high up it is lost in the falling flakes.
  float high = smoothstep(3.0, 40.0, uHeight);
  float covered = 1.0 - smoothstep(mix(-0.02, -0.75, high), mix(0.03, 0.55, high), dir.z);
  light *= 1.0 - 0.9 * covered;
  vec2 p;
  // The first row stands nearer: whoever rises sees it sink before the rest.
  for (int i = 0; i < 2; i++) {
    p = plate(dir, i == 0 ? 62.0 : 30.0);
    p.y = 2.0 * p.y - 1.0; // the town fills only the lower half
    if (!inside(p)) continue;
    vec4 town = i == 0 ? textureLod(uTown, p, uLevel) : textureLod(uTownFront, p, uLevel);
    if (town.a < 0.002) continue;
    float row = float(i);
    vec2 half_ = vec2(p.x, (clamp(p.y, 0.003, 0.997) + row) * 0.5);
    float turned = textureLod(uTownStar, half_, max(uLevel - 1.0, 0.0)).r;
    vec3 stands = town.rgb * town.rgb * vec3(1.1, 1.0, 0.84) * (sky + embers + uFlood * (0.12 + 3.6 * turned * turned)) * 2.7;
    float alley = textureLod(uTownAlley, half_, max(uLevel - 1.0, 0.0)).r;
    vec3 warm = alley * alley * 4.0 * uAlley * vec3(1.0, 0.58, 0.26);
    for (int group = 0; group < 3; group++) warm += windows(p, group, row);
    light = mix(light, stands, town.a) + warm;
    covered = max(covered, town.a);
  }
  p = plate(dir, 10.0);
  if (inside(p)) {
    vec4 side = textureLod(uSide, p, uLevel);
    vec3 lamp = textureLod(uSideLamp, p, uLevel).rgb;
    light = mix(light, side.rgb * side.rgb * floods * 2.7, side.a) + side.a * lamp * lamp * 2.0 * uLampShown;
    covered = max(covered, side.a);
  }
  p = plate(dir, 2.1);
  if (uBeside > 0.0 && inside(p)) {
    // Twigs pass close to the lens: out of focus, then gone.
    vec4 near = textureLod(uNear, p, uLevel + 2.5 * smoothstep(0.3, 2.5, uHeight));
    near.a *= uBeside * (1.0 - smoothstep(0.86, 0.95, gAbove) * smoothstep(0.1, 0.8, uHeight));
    vec3 lamp = textureLod(uNearLamp, p, uLevel).rgb;
    light = mix(light, near.rgb * near.rgb * (sky + 0.12 * uFlood) * 2.0, near.a) + near.a * lamp * lamp * 2.0 * uLampShown;
    covered = max(covered, near.a);
  }
  color = vec4(light, covered);
}`,
};

/** Falling snow through the same lens. Focus is at infinity. */
export const FLAKES = {
  vertex: `${HEAD}
layout(location = 0) in vec4 aSeed;
layout(location = 1) in vec4 aMore;
uniform mat3 uTurn;     // street to camera: rows right, up, back
uniform vec2 uFocal;    // pixels
uniform vec2 uHalf;
uniform float uPixel;
uniform vec3 uBox;      // half the width, the height, the size of a flake
uniform vec2 uClock;    // now and a shutter earlier
uniform vec2 uRise;     // the height of the eye at both
uniform vec3 uLamp;
uniform vec3 uLampLight;
uniform vec3 uSkyLight;
uniform float uOn;
out vec2 vPlace;
flat out vec4 vShape;
flat out vec3 vColor;
flat out vec2 vTile;
vec3 flake(float t, float rise) {
  float speed = 0.75 + 0.55 * aMore.x;
  vec3 p = vec3(aSeed.xy * 2.0 - 1.0, aSeed.z);
  p.xy *= uBox.x;
  p.z *= uBox.y;
  p.xy += vec2(0.34, 0.12) * t + 0.10 * vec2(sin(t * (0.9 + aMore.y) + 30.0 * aMore.z), cos(t * (0.7 + aMore.z) + 50.0 * aMore.y));
  p.z -= speed * t + rise;
  return p;
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vec3 now = flake(uClock.x, uRise.x);
  vec3 was = flake(uClock.y, uRise.y);
  vec3 size = vec3(uBox.x * 2.0, uBox.x * 2.0, uBox.y);
  vec3 shift = vec3(uBox.x, uBox.x, 0.35 * uBox.x);
  vec3 wrapped = mod(now + shift, size) - shift;
  was += wrapped - now;
  now = wrapped;
  vec3 a = uTurn * now;
  vec3 b = uTurn * was;
  float away = length(now);
  if (a.z > -0.05 || b.z > -0.05) return;
  vec2 head = a.xy / -a.z * uFocal;
  vec2 tail = b.xy / -b.z * uFocal;
  vec2 move = head - tail;
  float len = length(move);
  vec2 way = len > 0.01 ? move / len : vec2(1.0, 0.0);
  float kind = uBox.z * (0.55 + 0.9 * aSeed.w * aSeed.w);  // radius in metres
  float hole = 0.0042;                                     // of the lens
  float radius = (kind + hole) / -a.z * uFocal.y;
  float share = kind * kind / ((kind + hole) * (kind + hole));
  float drawn = max(radius, 0.75 * uPixel);
  share *= radius * radius / (drawn * drawn);
  len = min(len, 260.0 * uPixel);
  float smear = 1.7 * drawn / (1.7 * drawn + len);
  // Under the shade only, by the inverse square, and brighter against the light.
  vec3 to = uLamp - now;
  float d2 = dot(to, to);
  vec3 toLamp = to / sqrt(d2);
  float cone = smoothstep(0.10, 0.42, toLamp.z) * (0.35 + 0.65 * toLamp.z * toLamp.z);
  float against = 0.5 + 0.5 * dot(normalize(now), toLamp);
  float phase = 0.4 + 3.4 * against * against * against;
  vec3 light = uLampLight * cone * phase * 2.2 / (d2 + 0.03) + uSkyLight * vec3(0.42, 0.62, 1.0) * 1.5 * (1.0 - 0.92 * smoothstep(9.0, 30.0, drawn / uPixel));
  float turnOver = 0.75 + 0.45 * sin(uClock.x * (2.0 + 5.0 * aMore.w) + 60.0 * aMore.x);
  float edge = smoothstep(0.0, 0.18, now.z + shift.z) * smoothstep(1.0, 0.8, abs(now.x) / uBox.x) * smoothstep(1.0, 0.8, abs(now.y) / uBox.x) * smoothstep(uBox.y - shift.z, (uBox.y - shift.z) * 0.8, now.z);
  vColor = light * share * smear * turnOver * edge * uOn * smoothstep(0.07, 0.16, away);
  if (max(vColor.r, vColor.b) < 0.0006) return;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float reach = drawn * 1.35;
  vec2 at = way * corner.x * (reach + 0.5 * len) + vec2(-way.y, way.x) * corner.y * reach;
  vPlace = at / reach;
  vShape = vec4(0.5 * len / reach, way, drawn / uPixel);
  vTile = vec2(step(0.5, aMore.y), step(0.5, aMore.z));
  vec2 middle = head - way * 0.5 * len;
  gl_Position = vec4((middle + at) / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
in vec2 vPlace;
flat in vec4 vShape;
flat in vec3 vColor;
flat in vec2 vTile;
uniform sampler2D uDiscs;
out vec4 color;
void main() {
  float along = dot(vPlace, vShape.yz);
  vec2 p = vPlace - vShape.yz * clamp(along, -vShape.x, vShape.x);
  float soft = exp(-3.2 * dot(p, p));
  // How long the moving disc covered this place, for a disc of radius 0.74.
  float across = dot(vPlace, vec2(-vShape.z, vShape.y));
  float chord = sqrt(max(0.0, 0.5476 - across * across));
  float covered = min(along + chord, vShape.x) - max(along - chord, -vShape.x);
  float smear = max(covered, 0.0) / max(2.0 * vShape.x, 0.0001) * smoothstep(0.0, 0.35, chord);
  float disc = vShape.w > 2.5 ? texture(uDiscs, (clamp(vPlace * 0.82, -0.98, 0.98) * 0.5 + 0.5 + vTile) * 0.5).r * 1.25 : soft;
  float moving = smoothstep(0.08, 0.5, vShape.x);
  float shape = mix(disc, smear * (1.0 + 1.6 * vShape.x), moving);
  color = vec4(vColor * mix(soft, shape, smoothstep(2.5, 5.0, vShape.w)), 0.0);
}`,
};

/** Light becomes a picture: dust in front of the haze, exposure, film, grain. */
export const FINISH = {
  vertex: SCREEN,
  fragment: `${HEAD}
uniform sampler2D uScene;
uniform sampler2D uHaze;
uniform sampler2D uNoise;
uniform vec2 uResolution;
uniform vec2 uSpread;
uniform mat3 uRay;
uniform vec3 uEye;
uniform vec4 uTime; // time, wind, pattern, arms
uniform float uPeak;
uniform vec4 uMix;  // haze behind what stands in front, dust, exposure, grain
uniform vec4 uGlare; // the lamp: place in pixels, strength, size
uniform vec3 uGlareTint;
uniform float uBloom; // light of the stars that the lens spreads over the picture
out vec4 color;
${SHEAR}
vec3 dust(vec2 ndc, vec3 haze) {
  vec3 dir = normalize(uRay * vec3(ndc * uSpread, -1.0));
  float way = -uEye.y / dir.y;
  if (way <= 0.0) return haze;
  vec2 hit = uEye.xz + dir.xz * way;
  float r = length(hit);
  if (r > 1.35) return haze;
  float psi = atan(hit.x, -hit.y) - uTime.z - shear(r) * uTime.y - uPeak;
  float m = psi;
  for (int i = 0; i < 4; i++) m = psi + 0.5 * uTime.w * sin(2.0 * m);
  float lr = log(r + 0.05);
  // Noise in the frame of the stars, sheared by the turning disc into threads.
  vec2 q = vec2(psi + shear(r) * (uTime.y + 0.55 * min(-uTime.y, 1.0) - 0.62 * (1.0 - min(-uTime.y, 1.0))), lr) / ${TAU};
  float foot = way * uSpread.y * 2.0 / uResolution.y / max(abs(dir.y), 0.05) / (r + 0.05) / ${TAU};
  float level = log2(max(foot * 512.0 * 3.0, 1.0));
  vec4 a = textureLod(uNoise, q * 3.0, level);
  vec4 b = textureLod(uNoise, q * vec2(7.0) + 0.37, level + 1.22);
  float disc = smoothstep(1.1, 0.7, r) * smoothstep(0.03, 0.2, r);
  // The main lanes run along the inner edge of each arm.
  float lane = pow(0.5 + 0.5 * cos(2.0 * psi + 1.15), 7.0);
  float tau = disc * (3.2 * uTime.w * lane * (0.25 + 1.5 * a.g) + 1.7 * a.g * a.g * (0.4 + b.b) + 0.5 * b.b * b.g);
  float thin = uMix.y * smoothstep(0.03, 0.3, abs(dir.y));
  vec3 through = exp(-tau * vec3(0.72, 1.0, 1.36) * thin);
  vec4 c = textureLod(uNoise, q * vec2(19.0) + 0.71, level + 2.66);
  float clumps = 0.40 + 1.1 * a.r * (0.35 + 1.3 * b.r) + 1.1 * c.a * c.r * c.g + 0.35 * c.g * b.r;
  return haze * mix(vec3(1.0), through * mix(1.0, clumps * 1.25, disc), thin > 0.0 ? min(1.0, thin * 1.5) : 0.0);
}
// A smaller copy of the stars without its squares: four soft samples.
vec3 spread(vec2 p, float level) {
  vec2 size = vec2(textureSize(uScene, int(level)));
  vec2 at = p * size - 0.5;
  vec2 f = fract(at);
  at -= f;
  vec2 g = 1.0 - f;
  vec2 a = g * g * g / 6.0;
  vec2 b = (4.0 - 3.0 * f * f * (2.0 - f)) / 6.0;
  vec2 d = f * f * f / 6.0;
  vec2 c = 1.0 - a - b - d;
  vec2 low = a + b;
  vec2 high = c + d;
  vec2 u = (at - 0.5 + b / low) / size;
  vec2 v = (at + 1.5 + d / high) / size;
  return low.y * (low.x * textureLod(uScene, u, level).rgb + high.x * textureLod(uScene, vec2(v.x, u.y), level).rgb)
    + high.y * (low.x * textureLod(uScene, vec2(u.x, v.y), level).rgb + high.x * textureLod(uScene, v, level).rgb);
}
void main() {
  vec2 p = gl_FragCoord.xy / uResolution;
  vec4 scene = textureLod(uScene, p, 0.0);
  vec3 light = scene.rgb;
  if (uMix.x >= 0.0) {
    // The lit air is in front of the lamp, the gas of the stars behind the roofs.
    vec3 haze = textureLod(uHaze, p, 0.0).rgb * (1.0 - uMix.x * clamp(scene.a, 0.0, 1.0));
    light += uMix.y > 0.0 ? dust(p * 2.0 - 1.0, haze) : haze;
  }
  if (uBloom > 0.0) {
    light += uBloom * (0.10 * spread(p, 3.0) + 0.13 * spread(p, 4.0) + 0.17 * spread(p, 5.0) + 0.20 * spread(p, 6.0) + 0.20 * spread(p, 7.0) + 0.20 * spread(p, 8.0));
  }
  if (uGlare.z > 0.0) {
    // The eye itself scatters: a glow without an edge, redder further out.
    vec2 g = (gl_FragCoord.xy - uGlare.xy) / uGlare.w;
    float d = length(g);
    // Lashes and dust on the lens: soft rays, no two alike.
    float turn = atan(g.y, g.x) / ${TAU};
    float ray = textureLod(uNoise, vec2(turn, 0.13), 3.0).b * textureLod(uNoise, vec2(2.0 * turn, 0.61), 2.0).a;
    light += uGlareTint * uGlare.z * 0.0005 * (0.4 + 3.0 * ray) / pow(1.0 + d * d / 0.012, 1.4) * smoothstep(0.01, 0.06, d);
    vec3 glow = 1.9 * vec3(1.0, 0.74, 0.44) / pow(1.0 + d * d / 0.0011, 1.5)
      + 0.16 * vec3(1.0, 0.62, 0.30) / pow(1.0 + d * d / 0.020, 1.5)
      + 0.030 * vec3(1.0, 0.52, 0.22) / pow(1.0 + d * d / 0.34, 1.5);
    light += glow * uGlare.z / 950.0;
  }
  vec2 far = (p - 0.5) * vec2(0.8, 1.0);
  light *= uMix.z * (1.0 - 0.7 * dot(far, far));
  // Film: a soft toe, a long shoulder, and bright colours that turn white.
  float peak = max(light.r, max(light.g, light.b));
  light = mix(light, vec3(dot(light, vec3(0.3333))), 0.5 * smoothstep(1.4, 10.0, peak));
  vec3 shown = clamp((light * (2.51 * light + 0.03)) / (light * (2.43 * light + 0.59) + 0.14), 0.0, 1.0);
  shown = mix(1.055 * pow(max(shown, vec3(0.00001)), vec3(1.0 / 2.4)) - 0.055, shown * 12.92, vec3(lessThan(shown, vec3(0.0031308))));
  vec2 cell = gl_FragCoord.xy + uMix.w * vec2(37.0, 17.0);
  float n = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(cell + 0.7, vec2(39.346, 11.135))) * 24634.6345) - 1.0;
  float bright = dot(shown, vec3(0.3333));
  color = vec4(shown + n * (0.006 + 0.05 * bright * (1.0 - bright)), 1.0);
}`,
};
