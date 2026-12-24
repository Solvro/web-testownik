import { CLUSTER_STEP, FADE_DELAY } from "./stops";

const HEAD = `#version 300 es
precision highp float;
`;

/** Two sky colours, a tint near the middle and enough noise to hide banding. */
export const SKY = {
  vertex: `${HEAD}
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`,
  fragment: `${HEAD}
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform vec3 uInner;
uniform vec3 uOuter;
out vec4 color;
void main() {
  vec2 p = (gl_FragCoord.xy / uResolution - uCenter)
    * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 sky = mix(uInner, uOuter, smoothstep(0.0, 0.95, length(p)));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  color = vec4(sky + (noise - 0.5) / 255.0, 1.0);
}`,
};

/** The disc in its own plane: density glow, clock bars, peak wedge, week ring. */
export const DISC = {
  vertex: `${HEAD}
uniform mat4 uMatrix;
out vec2 vPlace;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vPlace = corner * 1.32;
  gl_Position = uMatrix * vec4(vPlace.x * 100.0, 0.0, vPlace.y * 100.0, 1.0);
}`,
  fragment: `${HEAD}
const float CORE = 0.2;
uniform sampler2D uActivity;
uniform float uHours[24];
uniform float uGlow;
uniform float uClock;
uniform float uPeak;
uniform vec2 uRing;
uniform float uRingOn;
uniform float uWeekSpan;
uniform float uFront;
uniform float uReplay;
uniform float uTint;
in vec2 vPlace;
out vec4 color;
void main() {
  float r = length(vPlace);
  float turn = fract(atan(vPlace.x, 0.00001 - vPlace.y) / 6.2831853);
  float edge = max(fwidth(r), 0.00001);
  float inside = smoothstep(CORE - 0.04, CORE + 0.03, r) * (1.0 - smoothstep(0.96, 1.03, r));
  float day = (r * r - CORE * CORE) / (1.0 - CORE * CORE);
  vec2 cell = texture(uActivity, vec2(turn, clamp(day * uWeekSpan, 0.0, 1.0))).rg;
  vec3 body = mix(vec3(1.0, 0.36, 0.20), vec3(0.32, 0.55, 1.0), cell.g);
  // The disc itself is even; only answers make it brighter.
  float density = 0.06 + 0.10 * exp(-2.6 * (r - CORE)) + 0.95 * cell.r;
  float reached = 1.0 - smoothstep(uFront - 0.02, uFront + 0.01, r);
  float flare = reached * exp(-max(uFront - r, 0.0) * 9.0);
  float replayed = mix(0.25, 1.0, reached) + 3.0 * flare;
  vec3 light = body * density * inside * uGlow * mix(1.0, replayed, uReplay);

  float slot = turn * 24.0;
  int hour = int(slot);
  float isPeak = float(hour == int(uPeak)) * step(0.0, uPeak);
  float gap = 0.12 / max(r, 0.2);
  float lane = smoothstep(gap, gap + 24.0 * edge / 6.28, fract(slot))
    * (1.0 - smoothstep(1.0 - gap - 24.0 * edge / 6.28, 1.0 - gap, fract(slot)));
  float top = 1.05 + 0.18 * uHours[hour] * uClock;
  float bar = lane * smoothstep(1.05 - edge, 1.05, r) * (1.0 - smoothstep(top, top + edge, r))
    * step(0.004, uHours[hour]);
  vec3 gold = vec3(1.0, 0.76, 0.34);
  light += uClock * (bar * mix(vec3(0.27, 0.40, 0.68), gold, isPeak)
    + isPeak * gold * 0.20 * smoothstep(CORE, 1.0, r) * step(r, 1.05));

  float ring = smoothstep(uRing.x - edge, uRing.x, r) * (1.0 - smoothstep(uRing.y, uRing.y + edge, r));
  float rim = (r - uRing.y) / (1.3 * edge + 0.002);
  light += uRingOn * gold * (ring * (0.42 + 0.9 * cell.r) + 0.9 * exp(-rim * rim));
  color = vec4(mix(light, gold * dot(light, vec3(0.4)), uTint), 0.0);
}`,
};

/** Every point: answers, quiz clusters, the far background and the sparks. */
export const STARS = {
  vertex: `${HEAD}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec4 aKind; // kind, size, seed, and: week, cluster or delay
uniform mat4 uMatrix;
uniform float uScale;
uniform float uPixel;
uniform float uLargest;
uniform float uStars;
uniform float uClusters;
uniform float uClusterTime;
uniform float uSparks;
uniform float uSparkTime;
uniform float uLift;
uniform float uReplay;
uniform vec2 uTwinkle; // how much, and the time
uniform float uFar;
uniform float uFront;
uniform vec2 uRing;
uniform float uRingOn;
uniform vec4 uQuiet;
uniform float uExposure;
out vec4 vColor;
void main() {
  vec3 place = aPlace;
  float flight = clamp((uSparkTime - aKind.w) / 1.15, 0.0, 1.0);
  if (aKind.x < 1.5) {
    place.y *= uLift;
  } else if (aKind.x > 3.5) {
    float left = 1.0 - flight;
    place *= 1.0 - left * left * left;
  }
  vec4 at = uMatrix * vec4(place, 1.0);
  float depth = max(at.w, 0.01);
  float size = aKind.y * uScale / depth;
  float smallest = 1.7 * uPixel;
  float alpha = min(1.0, (size * size) / (smallest * smallest));
  vec3 tint;
  if (aKind.x < 1.5) {
    float r = length(aPlace.xz) / 100.0;
    float reached = 1.0 - smoothstep(uFront - 0.01, uFront, r);
    // Weeks with more answers flare up more.
    float flare = reached * exp(-max(uFront - r, 0.0) * 10.0) * (0.6 + 4.4 * aKind.w);
    float replayed = mix(1.0, mix(0.25, 1.0, reached) + flare, uReplay);
    float chosen = smoothstep(uRing.x - 0.004, uRing.x, r) * (1.0 - smoothstep(uRing.y, uRing.y + 0.004, r));
    tint = aKind.x < 0.5
      ? vec3(1.0, 0.40, 0.24)
      : mix(vec3(0.74, 0.85, 1.0), vec3(1.0, 0.97, 0.90), aKind.z);
    tint = mix(tint, vec3(1.0, 0.82, 0.46), chosen * uRingOn);
    alpha *= uStars * replayed * mix(1.0, mix(0.2, 1.4, chosen), uRingOn);
    size *= mix(1.0, 1.7, chosen * uRingOn);
  } else if (aKind.x < 2.5) {
    float since = uClusterTime - aKind.w * ${CLUSTER_STEP.toFixed(2)};
    alpha *= uClusters * smoothstep(0.0, 0.25, since) * (1.0 + 2.2 * exp(-3.0 * max(since, 0.0)));
    tint = vec3(1.0, 0.80, 0.42);
  } else if (aKind.x < 3.5) {
    alpha *= uFar * 0.6;
    tint = vec3(0.60, 0.74, 1.0);
  } else {
    alpha *= uSparks * smoothstep(0.0, 0.1, flight) * (1.0 + 1.6 * (1.0 - flight));
    tint = vec3(1.0, 0.72, 0.30);
  }
  alpha *= 1.0 + 0.38 * uTwinkle.x * sin(uTwinkle.y * (0.9 + 1.9 * aKind.z) + aKind.z * 97.0);
  vec2 screen = at.xy / depth;
  vec2 inside = smoothstep(uQuiet.xy - 0.12, uQuiet.xy + 0.02, screen)
    * (1.0 - smoothstep(uQuiet.zw - 0.02, uQuiet.zw + 0.12, screen));
  alpha *= (1.0 - 0.88 * inside.x * inside.y) * smoothstep(2.0, 9.0, depth);
  vColor = vec4(tint * alpha * uExposure, 0.0);
  gl_PointSize = clamp(size, smallest, uLargest * uPixel);
  gl_Position = alpha < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : at;
}`,
  fragment: `${HEAD}
in vec4 vColor;
out vec4 color;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float fall = max(0.0, 1.0 - dot(p, p));
  color = vColor * (0.35 * fall * fall + 0.95 * smoothstep(0.55, 0.95, fall));
}`,
};

/** Tapered light streaks, wide enough in CSS pixels to survive a sharp screen. */
export const STREAKS = {
  vertex: `${HEAD}
layout(location = 0) in vec4 aSeed; // angle, radius, depth, warmth
uniform float uTravel;
uniform float uSpeed;
uniform float uOn;
uniform vec2 uHalf;
uniform vec2 uCenter;
uniform float uFocal;
uniform vec4 uCalm; // place, reach and strength: streaks step back beside the probe
out vec4 vColor;
out float vAcross;
void main() {
  float depth = fract(aSeed.z - uTravel);
  float near = 0.25 + depth * 11.0;
  float far = near + 0.02 + uSpeed * 2.6;
  vec2 lane = vec2(cos(aSeed.x), sin(aSeed.x)) * aSeed.y;
  vec2 middle = uCenter * uHalf * 2.0 - uHalf;
  vec2 head = middle + lane * uFocal * uHalf.y / near;
  vec2 tail = middle + lane * uFocal * uHalf.y / far;
  float along = float(gl_VertexID >> 1);
  vAcross = float(gl_VertexID & 1) * 2.0 - 1.0;
  vec2 direction = normalize(head - tail + vec2(0.0001));
  vec2 side = vec2(-direction.y, direction.x);
  float width = mix(1.5, 0.35, along) * (0.65 + 0.7 / (0.5 + near * 0.25));
  // Never shorter than wide: at rest it is a round speck.
  tail = head - direction * max(length(head - tail), 2.4);
  vec2 at = mix(head, tail, along) + side * vAcross * width;
  float alpha = uOn * mix(1.0, 0.0, along) * (1.0 - smoothstep(0.8, 1.0, depth)) * (0.25 + 0.75 * min(1.0, 3.0 / near));
  alpha *= 1.0 - uCalm.w * (1.0 - smoothstep(0.7 * uCalm.z, 1.8 * uCalm.z, distance(at, uCalm.xy)));
  vColor = vec4(mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.84, 0.56), step(0.8, aSeed.w)) * alpha, 0.0);
  gl_Position = vec4(at / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
in vec4 vColor;
in float vAcross;
out vec4 color;
void main() {
  color = vColor * (1.0 - vAcross * vAcross);
}`,
};

/** Something round passing by, the probe, or the single point at the start. */
export const BODY = {
  vertex: `${HEAD}
uniform vec2 uHalf;
uniform vec3 uCircle; // centre from the middle and radius, in CSS pixels
uniform float uReach;
out vec2 vPlace;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vPlace = corner * uReach;
  gl_Position = vec4((uCircle.xy + vPlace * uCircle.z) / uHalf, 0.0, 1.0);
}`,
  fragment: `${HEAD}
uniform int uBody; // 0 point, 1 moon, 2 sun, 3 neptune, 4 voyager, 5 halo
uniform float uOn;
uniform float uEdge;
in vec2 vPlace;
out vec4 color;
float box(vec2 p, vec2 size) {
  vec2 d = abs(p) - size;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float rod(vec2 p, vec2 a, vec2 b, float width) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - width;
}
void main() {
  float d = length(vPlace);
  float solid = 1.0 - smoothstep(1.0 - uEdge, 1.0 + uEdge, d);
  vec3 light = vec3(0.0);
  if (uBody == 0) {
    vec3 warm = vec3(1.0, 0.86, 0.62);
    light = warm * (solid + 0.5 * exp(-1.3 * max(d - 1.0, 0.0)) * (1.0 - smoothstep(4.0, 9.0, d)));
    solid = 0.0;
  } else if (uBody == 5) {
    light = vec3(1.0, 0.72, 0.42) * 0.17 * exp(-2.4 * d) * (1.0 - smoothstep(1.0, 2.4, d));
    solid = 0.0;
  } else if (uBody == 4) {
    // Seen a little from the side: the white dish in front, the booms behind.
    vec2 p = vPlace;
    vec2 q = mat2(0.940, 0.342, -0.342, 0.940) * (p - vec2(0.0, 0.12)) / vec2(0.40, 0.50);
    float dish = 1.0 - smoothstep(1.0 - 2.5 * uEdge, 1.0 + 2.5 * uEdge, length(q));
    float bowl = length(q - vec2(0.16, 0.10));
    float back = rod(p, vec2(0.0, -0.1), vec2(-1.02, -0.62), 0.009);
    back = min(back, rod(p, vec2(0.0, -0.16), vec2(-0.98, -0.66), 0.006));
    back = min(back, rod(p, vec2(0.1, -0.12), vec2(0.62, -0.46), 0.012));
    back = min(back, rod(p, vec2(0.50, -0.38), vec2(0.86, -0.62), 0.052));
    back = min(back, rod(p, vec2(-0.1, 0.1), vec2(-0.72, 0.46), 0.010));
    back = min(back, box(p - vec2(-0.70, 0.46), vec2(0.09, 0.07)));
    back = min(back, box(p - vec2(0.02, -0.30), vec2(0.22, 0.10)));
    float frame = 1.0 - smoothstep(-uEdge, uEdge, back);
    float feed = min(length(p - vec2(0.09, 0.17)) - 0.058, rod(p, vec2(-0.24, 0.40), vec2(0.09, 0.17), 0.007));
    feed = min(feed, rod(p, vec2(0.27, 0.42), vec2(0.09, 0.17), 0.007));
    feed = min(feed, rod(p, vec2(0.02, -0.26), vec2(0.09, 0.17), 0.007));
    float struts = 1.0 - smoothstep(-uEdge, uEdge, feed);
    vec3 white = mix(vec3(1.0, 0.95, 0.86), vec3(0.42, 0.50, 0.66), smoothstep(0.1, 1.25, bowl));
    white *= 0.82 + 0.18 * smoothstep(0.86, 0.96, length(q));
    light = mix(vec3(0.62, 0.52, 0.36) * frame, mix(white, vec3(0.20, 0.23, 0.32), struts), dish);
    solid = max(frame, dish);
    light *= solid;
  } else {
    float z = sqrt(max(0.0, 1.0 - d * d));
    if (uBody == 2) {
      vec3 surface = mix(vec3(1.0, 0.52, 0.12), vec3(1.0, 0.90, 0.62), z);
      light = surface * solid + vec3(1.0, 0.60, 0.22) * 0.6 * exp(-7.5 * max(d - 1.0, 0.0))
        * (1.0 - smoothstep(1.2, 1.7, d)) * (1.0 - solid);
    } else {
      float lit = max(0.0, dot(vec3(vPlace, z), normalize(vec3(-0.7, 0.45, 0.5))));
      vec3 base = uBody == 1 ? vec3(0.86, 0.85, 0.80) : vec3(0.26, 0.46, 0.92);
      light = base * (0.05 + lit) * solid;
    }
  }
  color = vec4(light * uOn, solid * uOn);
}`,
};

/** A hundred small galaxies, one per percent of people. */
export const FIELD = {
  vertex: `${HEAD}
layout(location = 0) in vec4 aPlace; // centre, radius
layout(location = 1) in vec4 aLook; // rank, tilt, spin, mine
uniform mat4 uMatrix;
uniform float uTime;
uniform float uBand;
uniform float uOn;
uniform vec4 uQuiet;
out vec2 vPlace;
out vec4 vColor;
out float vSpin;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vPlace = corner;
  vSpin = aLook.z;
  vec3 a = vec3(cos(aLook.z), 0.0, sin(aLook.z));
  vec3 b = vec3(-sin(aLook.z) * cos(aLook.y), sin(aLook.y), cos(aLook.z) * cos(aLook.y));
  vec4 middle = uMatrix * vec4(aPlace.xyz, 1.0);
  gl_Position = uMatrix * vec4(aPlace.xyz + (a * corner.x + b * corner.y) * aPlace.w, 1.0);
  // Weakest first, over 2.5 seconds. The very weakest go out completely.
  float order = (99.0 - aLook.x) / max(1.0, 100.0 - uBand);
  float out_ = aLook.x >= uBand ? smoothstep(0.0, 0.35, uTime - ${FADE_DELAY.toFixed(2)} - order * 2.5) : 0.0;
  float bright = mix(1.25, 0.5, aLook.x / 99.0);
  vec2 screen = middle.xy / middle.w;
  vec2 inside = smoothstep(uQuiet.xy - 0.1, uQuiet.xy, screen) * (1.0 - smoothstep(uQuiet.zw, uQuiet.zw + 0.1, screen));
  float dim = 1.0 - 0.8 * inside.x * inside.y * (1.0 - aLook.w);
  vec3 tint = mix(vec3(0.52, 0.70, 1.0), vec3(1.0, 0.74, 0.28), aLook.w);
  vColor = vec4(tint * uOn * dim * mix(bright, 0.13 * clamp(order, 0.0, 1.0), out_) * (1.0 + 0.7 * aLook.w), aLook.w);
}`,
  fragment: `${HEAD}
in vec2 vPlace;
in vec4 vColor;
in float vSpin;
out vec4 color;
void main() {
  float r = length(vPlace);
  float arms = 0.5 + 0.5 * cos(2.0 * atan(vPlace.y, vPlace.x + 0.00001) - 9.0 * sqrt(r) + vSpin);
  float fall = max(0.0, 1.0 - r);
  float light = 1.6 * exp(-r * r * 60.0) + fall * fall * (0.28 + 0.85 * arms);
  vec3 tint = mix(vColor.rgb, vec3(dot(vColor.rgb, vec3(0.45))), 0.45 * exp(-r * r * 30.0));
  color = vec4(tint * light, 0.0);
}`,
};

/** The black hole: a dark disc, its bright rim and one ring per wrong answer. */
export const HOLE = {
  vertex: `${HEAD}
uniform mat4 uMatrix;
uniform vec3 uRight;
uniform vec3 uUp;
out vec2 vPlace;
void main() {
  vPlace = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  gl_Position = uMatrix * vec4((uRight * vPlace.x + uUp * vPlace.y) * 19.0, 1.0);
}`,
  fragment: `${HEAD}
uniform float uTilt;
uniform float uRings;
uniform float uOn;
in vec2 vPlace;
out vec4 color;
void main() {
  const float SIZE = 0.30;
  float d = length(vPlace);
  float edge = max(fwidth(d), 0.00001);
  float dark = 1.0 - smoothstep(SIZE - edge, SIZE + edge, d);
  float line_ = (d - SIZE * 1.07) / 0.011;
  float halo = (d - SIZE * 1.15) / 0.075;
  float rim = exp(-line_ * line_) + 0.32 * exp(-halo * halo);
  vec2 flat_ = vec2(vPlace.x, vPlace.y / max(uTilt, 0.12));
  float e = length(flat_);
  float lane = (e - 0.42) / 0.54;
  float inside = smoothstep(0.0, 0.04, lane) * (1.0 - smoothstep(0.94, 1.0, lane));
  float line = 0.5 + 0.5 * cos((lane * uRings - 0.5) * 6.2831853);
  float disk = inside * (0.18 + 0.95 * line * line) * mix(1.0, 0.45, lane) * (0.85 + 0.35 * vPlace.x);
  float front = vPlace.y < 0.0 ? 1.0 : 1.0 - dark;
  disk *= front;
  vec3 light = vec3(1.0, 0.70, 0.40) * rim * (1.0 - dark * 0.6) + vec3(1.0, 0.36, 0.17) * disk;
  color = vec4(light * uOn, dark * (1.0 - min(disk, 1.0)) * uOn);
}`,
};

/** Joins the few stars of a light semester. */
export const LINES = {
  vertex: `${HEAD}
layout(location = 0) in vec3 aFrom;
layout(location = 1) in vec3 aTo;
uniform mat4 uMatrix;
uniform vec2 uHalf;
uniform float uOn;
uniform float uLift;
out vec4 vColor;
void main() {
  vec3 lift = vec3(1.0, uLift, 1.0);
  vec4 from = uMatrix * vec4(aFrom * lift, 1.0);
  vec4 to = uMatrix * vec4(aTo * lift, 1.0);
  vec4 at = (gl_VertexID >> 1) == 0 ? from : to;
  vec2 direction = normalize((to.xy / to.w - from.xy / from.w) * uHalf + vec2(0.0001));
  vec2 side = vec2(-direction.y, direction.x) * (float(gl_VertexID & 1) * 2.0 - 1.0) * 0.7;
  at.xy += side / uHalf * at.w;
  vColor = vec4(vec3(0.55, 0.70, 1.0) * 0.5 * uOn, 0.0);
  gl_Position = min(from.w, to.w) < 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : at;
}`,
  fragment: `${HEAD}
in vec4 vColor;
out vec4 color;
void main() {
  color = vColor;
}`,
};
