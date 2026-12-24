"use client";

// Adapted from https://canvasui.dev/docs/components/bubble
import { useEffect, useEffectEvent, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { createAdaptiveQuality } from "./runtime/adaptive-quality";
import { createHtmlInCanvasCapture } from "./runtime/html-in-canvas";
import { fitLensWindow } from "./runtime/lens-window";
import type {
  LensBounds,
  LensWindow,
  LensWindowLimits,
} from "./runtime/lens-window";
import {
  cappedDevicePixelRatio,
  createContentTexture,
  createFullscreenQuad,
  createProgramInBackground,
  deleteProgram,
  watchContextLoss,
} from "./runtime/webgl";
import type { LinkedProgram } from "./runtime/webgl";

export interface BubbleOptions {
  size?: number;
  trail?: number;
  follow?: number;
  blend?: number;
  speed?: number;
  refraction?: number;
  dispersion?: number;
  frost?: number;
  shine?: number;
  rim?: number;
  iridescence?: number;
  intensity?: number;
  colorA?: [number, number, number];
  colorB?: [number, number, number];
}

/** The droplet's canvas, placed in CSS pixels of the box it moves over. */
export interface LensFrame extends LensWindow {
  canvas: HTMLCanvasElement;
}

interface BubbleElements {
  /** The box the droplet moves over, showing the live content. */
  stage: HTMLElement;
  /** The hidden html-in-canvas host. */
  source: HTMLCanvasElement;
  /** The copy of the live content inside `source`; what the droplet refracts. */
  content: HTMLElement;
  output: HTMLCanvasElement;
  /**
   * Called after each frame is drawn, while the canvas can be read, and with
   * `null` once the droplet is gone.
   */
  onRender?: (lens: LensFrame | null) => void;
  /**
   * Called once if the shader does not build, the browser drops the WebGL
   * context or the page stays far too slow; rendering stops.
   */
  onUnavailable?: () => void;
}

interface BubbleInstance {
  setOptions: (options: BubbleOptions) => void;
  destroy: () => void;
}

const DEFAULTS: Required<BubbleOptions> = {
  size: 30,
  trail: 24,
  follow: 0.5,
  blend: 14,
  speed: 2,
  refraction: 80,
  dispersion: 1,
  frost: 0,
  shine: 0.25,
  rim: 0.5,
  iridescence: 1,
  intensity: 0.9,
  colorA: [0.2902, 0.4549, 0.7216],
  colorB: [0.4118, 0.4118, 0.4157],
};

const MAX_TRAIL = 24;
/** Room for a droplet trailing at an unhurried pace, at full resolution. */
const ROOM = 1.35;
/** The glints glide to a stop once the pointer has rested this long. */
const REST_AFTER_S = 1.5;
const REST_EASE_S = 1;
/** How far a bobbing badge strays from where it was measured. */
const BOB_MARGIN = 32;
/** Each step captures the content again; slow bobbing needs no more. */
const BOB_INTERVAL_S = 0.05;

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
void main () {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/*
 * Works in pixels of the whole stage (y up), whichever part of it the canvas
 * covers and however far it is stretched over it. The droplet is a smooth
 * union of spheres whose centres all lie on z = 0, seen straight on, which
 * `main` relies on.
 */
const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uContent;
uniform vec2 uResolution;
uniform vec2 uOrigin;
uniform vec2 uStretch;
uniform float uDpr;
uniform float uFade;
uniform float uTime;
uniform int uCount;
uniform vec2 uTrail[${String(MAX_TRAIL)}];
uniform float uTrailLength;
uniform float uBaseRadius;
uniform float uBlend;
uniform float uRefraction;
uniform float uDispersion;
uniform float uFrost;
uniform float uShine;
uniform float uRim;
uniform float uIridescence;
uniform float uIntensity;
uniform vec3 uColorA;
uniform vec3 uColorB;

const float EPS = 1e-4;
const int ITR = 16;

vec3 page (vec2 px, float lod) {
  vec2 uv = px / uResolution;
  return pow(textureLod(uContent, vec2(uv.x, 1.0 - uv.y), lod).rgb, vec3(2.2));
}

float rnd3D (vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453123);
}

float noise3D (vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);

  float a000 = rnd3D(i);
  float a100 = rnd3D(i + vec3(1.0, 0.0, 0.0));
  float a010 = rnd3D(i + vec3(0.0, 1.0, 0.0));
  float a110 = rnd3D(i + vec3(1.0, 1.0, 0.0));
  float a001 = rnd3D(i + vec3(0.0, 0.0, 1.0));
  float a101 = rnd3D(i + vec3(1.0, 0.0, 1.0));
  float a011 = rnd3D(i + vec3(0.0, 1.0, 1.0));
  float a111 = rnd3D(i + vec3(1.0, 1.0, 1.0));

  vec3 u = f * f * (3.0 - 2.0 * f);

  float k0 = a000;
  float k1 = a100 - a000;
  float k2 = a010 - a000;
  float k3 = a001 - a000;
  float k4 = a000 - a100 - a010 + a110;
  float k5 = a000 - a010 - a001 + a011;
  float k6 = a000 - a100 - a001 + a101;
  float k7 = -a000 + a100 + a010 - a110 + a001 - a101 - a011 + a111;

  return k0 + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y +
    k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z;
}

// Squared distance to each centre in the plane, fixed along the view ray.
float planar[${String(MAX_TRAIL)}];

float map (float z) {
  float radius = uBaseRadius * uTrailLength;
  float sum = 0.0;
  for (int i = 0; i < uCount; i++) {
    float d = sqrt(planar[i] + z * z) - (radius - uBaseRadius * float(i));
    sum += exp(-uBlend * d);
  }
  return -log(max(sum, 1e-12)) / uBlend;
}

vec3 surfaceNormal (vec3 p) {
  float radius = uBaseRadius * uTrailLength;
  vec3 gradient = vec3(0.0, 0.0, 1e-6);
  for (int i = 0; i < uCount; i++) {
    float len = max(sqrt(planar[i] + p.z * p.z), 1e-6);
    float weight = exp(-uBlend * (len - (radius - uBaseRadius * float(i))));
    gradient += weight * vec3(p.xy - uTrail[i], p.z) / len;
  }
  return normalize(gradient);
}

vec3 dropletColor (vec3 normal, vec3 rayDir) {
  vec3 reflectDir = reflect(rayDir, normal);
  float noisePosTime = noise3D(reflectDir * 2.0 + uTime);
  float noiseNegTime = noise3D(reflectDir * 2.0 - uTime);
  vec3 color0 = uColorA * noisePosTime;
  vec3 color1 = uColorB * noiseNegTime;
  return (color0 + color1) * uIntensity;
}

void main () {
  vec2 frag = gl_FragCoord.xy * uStretch + uOrigin;
  float minRes = min(uResolution.x, uResolution.y);
  float soft = 3.0 * max(uStretch.x, uStretch.y) / minRes;
  vec3 ray = vec3((frag * 2.0 - uResolution) / minRes, 1.0);
  vec3 rayDir = vec3(0.0, 0.0, -1.0);
  for (int i = 0; i < uCount; i++) {
    vec2 offset = ray.xy - uTrail[i];
    planar[i] = dot(offset, offset);
  }

  // A ray comes closest to the droplet at z = 0, so one look there settles
  // every pixel that misses it, without a march.
  outColor = vec4(0.0);
  if (map(0.0) > soft) {
    return;
  }
  float dist = 0.0;
  for (int i = 0; i < ITR; ++i) {
    dist = map(ray.z);
    ray.z -= dist;
    if (dist < EPS) break;
  }
  float cov = 1.0 - smoothstep(0.0, soft, dist);
  // The bottom of the stage dissolves, and the droplet with it.
  cov *= clamp(frag.y / max(uFade, 1.0), 0.0, 1.0);
  if (!(cov > 0.001)) {
    return;
  }

  vec3 n = surfaceNormal(ray);
  vec3 glints = pow(max(dropletColor(n, rayDir), 0.0), vec3(7.0));
  vec3 L = normalize(vec3(-0.5, 0.7, 0.6));
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 60.0);

  float depth = uRefraction * uDpr;
  float ca = uDispersion * 0.03;
  vec3 rvR = refract(rayDir, n, 1.0 / (1.33 - ca));
  vec3 rvG = refract(rayDir, n, 1.0 / 1.33);
  vec3 rvB = refract(rayDir, n, 1.0 / (1.33 + ca));
  vec2 offR = rvR.xy * (depth / max(abs(rvR.z), 0.35));
  vec2 offG = rvG.xy * (depth / max(abs(rvG.z), 0.35));
  vec2 offB = rvB.xy * (depth / max(abs(rvB.z), 0.35));
  float lod = max(uFrost * 5.0, log2(1.0 + length(offG) * 0.05 / uDpr));
  vec3 refr = vec3(
    page(frag + offR, lod).r,
    page(frag + offG, lod).g,
    page(frag + offB, lod).b);
  float edge = pow(1.0 - clamp(n.z, 0.0, 1.0), 1.5);
  refr *= 1.0 - 0.35 * uRim * edge;
  vec3 color = pow(max(refr, 0.0), vec3(1.0 / 2.2));
  color += glints * uIridescence;
  color += vec3(spec * uShine * 0.9);
  outColor = vec4(color * cov, cov);
}`;

/** An endless CSS animation and its paused double in the captured copy. */
interface MirroredBob {
  live: Animation;
  copy: Animation;
  /** Where it moves, in CSS pixels of the stage. */
  bounds: LensBounds;
}

function endlessAnimations(root: HTMLElement): Animation[] {
  return root
    .getAnimations({ subtree: true })
    .filter(
      (animation) =>
        animation.timeline === document.timeline &&
        animation.effect?.getTiming().iterations === Infinity,
    );
}

function overlaps(a: LensBounds, b: LensBounds): boolean {
  return (
    a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY
  );
}

function createBubble(
  elements: BubbleElements,
  options: BubbleOptions = {},
): BubbleInstance | null {
  const config = { ...DEFAULTS, ...options };
  const { stage, source, content, output, onRender, onUnavailable } = elements;

  const context = output.getContext("webgl2", {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: true,
  });
  const capture = createHtmlInCanvasCapture(source, content);
  if (context === null || context.isContextLost() || capture === null) {
    return null;
  }
  const gl = context;

  let linked: LinkedProgram | null = null;
  let raf = 0;
  let lastTime = 0;
  let running = false;
  let visible = true;
  let destroyed = false;
  let stopped = false;

  function giveUp(): void {
    if (!stopped && !destroyed) {
      stopped = true;
      running = false;
      cancelAnimationFrame(raf);
      onRender?.(null);
      onUnavailable?.();
    }
  }

  const cancelCompile = createProgramInBackground(
    gl,
    VERT,
    FRAG,
    "Bubble",
    (result) => {
      linked = result;
      if (result === null) {
        giveUp();
      } else {
        wakeIfNeeded();
      }
    },
  );

  const quad = createFullscreenQuad(gl);
  const contentTexture = createContentTexture(gl, true);
  const quality = createAdaptiveQuality({ onHopeless: giveUp });

  // The copy paints only when it changes, so moving the droplet captures
  // nothing. Always drawn whole and at one scale: a capture per position or
  // size makes the browser rasterise all its text again.
  let contentDirty = false;
  let isCaptured = false;
  capture.setOnPaint(() => {
    capture.reset();
    capture.draw();
    contentDirty = true;
    if (!isCaptured) {
      // The first upload is the slow one; the pointer should not wait for it.
      isCaptured = true;
      uploadContent();
    }
    wakeIfNeeded();
  });

  let stageWidth = 1;
  let stageHeight = 1;
  let fadeHeight = 0;
  let pointerBounds = stage.getBoundingClientRect();
  let ratio = 1;
  let bobs: MirroredBob[] | null = null;
  let bobsSyncedAt = 0;
  let lens: LensWindow | null = null;
  let lensLimits: LensWindowLimits;

  /** How far the smooth union of spheres swells past the head's centre. */
  function reachOf(headRadius: number, trailLength: number): number {
    const swell =
      (Math.log(trailLength + 1) / Math.max(config.blend, 0.5)) *
      (Math.min(stageWidth, stageHeight) / 2);
    return headRadius + swell + 4;
  }

  // Rays bend towards the middle, so they only leave the droplet's own box
  // where it is thinner than they reach.
  function refractionMargin(headRadius: number): number {
    return Math.max(Math.abs(config.refraction) - headRadius, 8);
  }

  // The output keeps one size: reallocating a canvas stalls the page, so a
  // droplet that trails further is stretched over the longer area instead.
  function measure(): void {
    stageWidth = Math.max(stage.clientWidth, 1);
    stageHeight = Math.max(stage.clientHeight, 1);
    ratio = cappedDevicePixelRatio() * quality.scale;
    const pixel = 1 / (window.devicePixelRatio || 1);
    const reach = reachOf(DEFAULTS.size, MAX_TRAIL);
    lensLimits = {
      stageWidth,
      stageHeight,
      pixel,
      side: Math.ceil((reach * 2 * ROOM) / pixel) * pixel,
    };
    sizeCanvas(
      output,
      Math.min(lensLimits.side, stageWidth),
      Math.min(lensLimits.side, stageHeight),
    );
    sizeCanvas(source, stageWidth, stageHeight);
    content.style.width = `${String(stageWidth)}px`;
    content.style.height = `${String(stageHeight)}px`;
    fadeHeight =
      stage.querySelector<HTMLElement>("[data-bubble-fade]")?.offsetHeight ?? 0;
    lens = null;
    bobs = null;
    capture?.requestPaint();
  }

  function sizeCanvas(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
  ): void {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${String(width)}px`;
    canvas.style.height = `${String(height)}px`;
  }

  // The badges keep bobbing on the page's compositor. Their doubles stand
  // still, so the copy does not repaint, except under the droplet.
  function mirrorBobs(): MirroredBob[] {
    const live = endlessAnimations(stage).filter(
      ({ effect }) =>
        effect instanceof KeyframeEffect &&
        effect.target !== null &&
        !content.contains(effect.target),
    );
    const copies = endlessAnimations(content);
    const bounds = stage.getBoundingClientRect();
    return copies.flatMap((copy, index) => {
      copy.pause();
      const twin = live.at(index);
      const target =
        copy.effect instanceof KeyframeEffect ? copy.effect.target : null;
      if (twin === undefined || target === null || index >= live.length) {
        return [];
      }
      const rect = target.getBoundingClientRect();
      return [
        {
          live: twin,
          copy,
          bounds: {
            minX: rect.left - bounds.left - BOB_MARGIN,
            minY: rect.top - bounds.top - BOB_MARGIN,
            maxX: rect.right - bounds.left + BOB_MARGIN,
            maxY: rect.bottom - bounds.top + BOB_MARGIN,
          },
        },
      ];
    });
  }

  /** True if any of the bobbing elements is under the droplet. */
  function syncBobs(area: LensBounds): boolean {
    bobs ??= mirrorBobs();
    const now = performance.now() / 1000;
    const isDue = now - bobsSyncedAt >= BOB_INTERVAL_S;
    let isAny = false;
    for (const { live, copy, bounds } of bobs) {
      if (overlaps(area, bounds)) {
        if (isDue) {
          copy.currentTime = live.currentTime;
          bobsSyncedAt = now;
        }
        isAny = true;
      }
    }
    return isAny;
  }

  const trailX = new Float32Array(MAX_TRAIL);
  const trailY = new Float32Array(MAX_TRAIL);
  const trailData = new Float32Array(MAX_TRAIL * 2);
  let headX = 0;
  let headY = 0;
  let targetX = headX;
  let targetY = headY;
  let pointerClientX = 0;
  let pointerClientY = 0;
  let presence = 0;
  let presenceTarget = 0;
  let hasPointer = false;
  let time = 0;
  let restingFor = 0;
  let isOverBob = false;
  let renderedSize = config.size;
  let renderedTrail = config.trail;

  function hideLens(): void {
    if (lens !== null) {
      lens = null;
      output.style.display = "none";
      onRender?.(null);
    }
  }

  function uploadContent(): void {
    if (!contentDirty) {
      return;
    }
    contentDirty = false;
    gl.bindTexture(gl.TEXTURE_2D, contentTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function render({ program, uniforms }: LinkedProgram): void {
    if (presence <= 0.004) {
      hideLens();
      return;
    }

    const count = Math.min(Math.max(Math.ceil(renderedTrail), 1), MAX_TRAIL);
    const trailLength = Math.min(Math.max(renderedTrail, 1), MAX_TRAIL);
    const minSide = Math.min(stageWidth, stageHeight);
    const headRadius = Math.max(renderedSize, 4) * presence;
    const baseRadius = (headRadius * 2) / (minSide * trailLength);
    const blend = Math.max(config.blend, 0.5);

    const area = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    for (let index = 0; index < count; index++) {
      const x = trailX[index];
      const y = trailY[index];
      trailData[index * 2] = (x * 2 - stageWidth) / minSide;
      trailData[index * 2 + 1] = (stageHeight - y * 2) / minSide;
      area.minX = Math.min(area.minX, x);
      area.maxX = Math.max(area.maxX, x);
      area.minY = Math.min(area.minY, y);
      area.maxY = Math.max(area.maxY, y);
    }
    const grow = (by: number): LensBounds => ({
      minX: area.minX - by,
      minY: area.minY - by,
      maxX: area.maxX + by,
      maxY: area.maxY + by,
    });
    const reach = reachOf(headRadius, trailLength);
    isOverBob = syncBobs(grow(reach + refractionMargin(headRadius)));
    uploadContent();
    const previous = lens;
    lens = fitLensWindow(previous, grow(reach), lensLimits);
    const width = Math.min(lensLimits.side, stageWidth);
    const height = Math.min(lensLimits.side, stageHeight);
    if (lens !== previous) {
      output.style.transform = `translate(${String(lens.left)}px, ${String(lens.top)}px) scale(${String(lens.width / width)}, ${String(lens.height / height)})`;
    }
    if (previous === null) {
      output.style.display = "block";
    }

    gl.viewport(0, 0, output.width, output.height);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, contentTexture);
    gl.uniform1i(uniforms.uContent, 0);
    gl.uniform2f(uniforms.uResolution, stageWidth * ratio, stageHeight * ratio);
    gl.uniform2f(
      uniforms.uOrigin,
      lens.left * ratio,
      (stageHeight - lens.top - lens.height) * ratio,
    );
    gl.uniform2f(uniforms.uStretch, lens.width / width, lens.height / height);
    gl.uniform1f(uniforms.uDpr, ratio);
    gl.uniform1f(uniforms.uFade, fadeHeight * ratio);
    gl.uniform1f(uniforms.uTime, time);
    gl.uniform1i(uniforms.uCount, count);
    gl.uniform2fv(uniforms["uTrail[0]"], trailData);
    gl.uniform1f(uniforms.uTrailLength, trailLength);
    gl.uniform1f(uniforms.uBaseRadius, baseRadius);
    gl.uniform1f(uniforms.uBlend, blend);
    gl.uniform1f(uniforms.uRefraction, config.refraction);
    gl.uniform1f(uniforms.uDispersion, Math.max(config.dispersion, 0));
    gl.uniform1f(uniforms.uFrost, Math.min(Math.max(config.frost, 0), 1));
    gl.uniform1f(uniforms.uShine, Math.max(config.shine, 0));
    gl.uniform1f(uniforms.uRim, Math.min(Math.max(config.rim, 0), 2));
    gl.uniform1f(uniforms.uIridescence, Math.max(config.iridescence, 0));
    gl.uniform1f(uniforms.uIntensity, Math.max(config.intensity, 0));
    gl.uniform3f(uniforms.uColorA, ...config.colorA);
    gl.uniform3f(uniforms.uColorB, ...config.colorB);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    onRender?.({ canvas: output, ...lens });
  }

  function frame(now: number): void {
    if (destroyed || stopped || linked === null || !visible) {
      running = false;
      return;
    }
    const elapsed = lastTime === 0 ? 0 : now - lastTime;
    lastTime = now;
    if (quality.sample(elapsed)) {
      measure();
    }
    const delta = Math.min(elapsed / 1000, 1 / 30);

    restingFor += delta;
    const pace = Math.min(
      Math.max(1 - (restingFor - REST_AFTER_S) / REST_EASE_S, 0),
      1,
    );
    time += delta * Math.max(config.speed, 0) * pace;

    const follow = Math.min(Math.max(config.follow, 0.02), 1);
    const kHead = follow >= 1 ? 1 : 1 - Math.exp(-delta * (3 + follow * 30));
    const kScale = 1 - Math.exp(-delta * 10);
    // Morphed inside the renderer so changes never recreate the WebGL
    // instance; the fractional last trail sphere fades instead of popping.
    const kMorph = 1 - Math.exp(-delta * 11);

    headX += (targetX - headX) * kHead;
    headY += (targetY - headY) * kHead;
    renderedSize += (config.size - renderedSize) * kMorph;
    renderedTrail += (config.trail - renderedTrail) * kMorph;
    for (let index = MAX_TRAIL - 1; index > 0; index--) {
      trailX[index] = trailX[index - 1];
      trailY[index] = trailY[index - 1];
    }
    trailX[0] = headX;
    trailY[0] = headY;
    let moved = Math.abs(targetX - headX) + Math.abs(targetY - headY);
    for (let index = 1; index < MAX_TRAIL; index++) {
      moved = Math.max(
        moved,
        Math.abs(trailX[index] - trailX[index - 1]) +
          Math.abs(trailY[index] - trailY[index - 1]),
      );
    }
    presence += (presenceTarget - presence) * kScale;

    render(linked);

    // Gone, or lying still under a resting pointer with nothing changing
    // beneath it.
    const isGone = presenceTarget === 0 && presence <= 0.004;
    const isAtRest =
      pace === 0 &&
      moved < 0.1 &&
      !isOverBob &&
      !contentDirty &&
      Math.abs(presenceTarget - presence) < 0.002 &&
      !isMorphing();
    if (isGone || isAtRest) {
      presence = presenceTarget;
      running = false;
      return;
    }
    // `quality` may have given up on the effect during this frame.
    if (running) {
      raf = requestAnimationFrame(frame);
    }
  }

  function isMorphing(): boolean {
    return (
      Math.abs(renderedSize - config.size) > 0.05 ||
      Math.abs(renderedTrail - config.trail) > 0.05
    );
  }

  function start(): void {
    if (
      destroyed ||
      stopped ||
      running ||
      !visible ||
      linked === null ||
      !isCaptured
    ) {
      return;
    }
    running = true;
    lastTime = 0;
    quality.reset();
    raf = requestAnimationFrame(frame);
  }

  /** Without a droplet there is nothing to keep current. */
  function wakeIfNeeded(): void {
    if (hasPointer || presence > 0.004) {
      start();
    }
  }

  const stopWatchingContext = watchContextLoss(output, giveUp);

  function onPointerMove(event: PointerEvent): void {
    // Scrolling without a pointer intentionally leaves the cached bounds alone.
    if (!hasPointer) {
      pointerBounds = stage.getBoundingClientRect();
    }
    pointerClientX = event.clientX;
    pointerClientY = event.clientY;
    targetX = pointerClientX - pointerBounds.left;
    targetY = pointerClientY - pointerBounds.top;
    if (!hasPointer) {
      headX = targetX;
      headY = targetY;
      trailX.fill(targetX);
      trailY.fill(targetY);
      hasPointer = true;
    }
    presenceTarget = 1;
    restingFor = 0;
    start();
  }

  function onPointerLeave(event: PointerEvent): void {
    // pointerout bubbles from every element left; only a null relatedTarget
    // means the pointer left the document.
    if (event.relatedTarget !== null) {
      return;
    }
    presenceTarget = 0;
    hasPointer = false;
    if (presence > 0.004) {
      start();
    }
  }

  function reprojectPointer(): void {
    if (!hasPointer || !visible) {
      return;
    }
    pointerBounds = stage.getBoundingClientRect();
    const x = pointerClientX - pointerBounds.left;
    const y = pointerClientY - pointerBounds.top;
    if (x !== targetX || y !== targetY) {
      targetX = x;
      targetY = y;
      start();
    }
  }

  // A scroll needs the frame budget more than the glints do.
  function onScroll(): void {
    restingFor = Math.max(restingFor, REST_AFTER_S + REST_EASE_S);
    reprojectPointer();
  }

  measure();

  // On the window: the hero's device layer sits above the stage's content, so
  // the content would miss the pointer over the devices.
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerout", onPointerLeave, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });

  const observer = new ResizeObserver(() => {
    if (
      stage.clientWidth === stageWidth &&
      stage.clientHeight === stageHeight
    ) {
      return;
    }
    measure();
    reprojectPointer();
    wakeIfNeeded();
  });
  observer.observe(stage);

  const intersection = new IntersectionObserver((entries) => {
    visible = entries.at(-1)?.isIntersecting ?? true;
    if (visible) {
      reprojectPointer();
      wakeIfNeeded();
    }
  });
  intersection.observe(stage);

  return {
    setOptions(next) {
      Object.assign(config, next);
      if (isMorphing()) {
        wakeIfNeeded();
      }
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      cancelCompile();
      stopWatchingContext();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerout", onPointerLeave);
      window.removeEventListener("scroll", onScroll);
      observer.disconnect();
      intersection.disconnect();
      gl.deleteTexture(contentTexture);
      if (linked !== null) {
        deleteProgram(gl, linked);
      }
      gl.deleteBuffer(quad);
      capture.setOnPaint(null);
      onRender?.(null);
    },
  };
}

export interface BubbleProps extends BubbleOptions {
  /** A second render of what `stageRef` shows; only the droplet sees it. */
  children: ReactNode;
  /** The positioned box the droplet moves over. */
  stageRef: RefObject<HTMLElement | null>;
  /** Called when the effect cannot run (any more); unmount it then. */
  onUnavailable?: () => void;
  onRender?: (lens: LensFrame | null) => void;
}

/**
 * A droplet that follows the pointer over `stageRef` and refracts it. The
 * page itself stays plain DOM: `children` are painted out of sight, for the
 * droplet to sample, so the content costs nothing extra to show or animate.
 * Needs html-in-canvas and WebGL2.
 */
export function Bubble({
  children,
  stageRef,
  onUnavailable,
  onRender,
  ...options
}: BubbleProps): React.JSX.Element {
  const sourceRef = useRef<HTMLCanvasElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<HTMLCanvasElement>(null);
  const instanceRef = useRef<BubbleInstance | null>(null);
  // Later changes go through setOptions instead of a rebuild.
  const initialOptions = useRef(options);

  const reportUnavailable = useEffectEvent(() => {
    onUnavailable?.();
  });
  const handleRender = useEffectEvent((lens: LensFrame | null) => {
    onRender?.(lens);
  });

  useEffect(() => {
    const stage = stageRef.current;
    const source = sourceRef.current;
    const content = contentRef.current;
    const output = outputRef.current;
    if (
      stage === null ||
      source === null ||
      content === null ||
      output === null
    ) {
      return;
    }
    instanceRef.current = createBubble(
      {
        stage,
        source,
        content,
        output,
        onRender: handleRender,
        onUnavailable: reportUnavailable,
      },
      initialOptions.current,
    );
    if (instanceRef.current === null) {
      reportUnavailable();
    }
    return () => {
      instanceRef.current?.destroy();
      instanceRef.current = null;
    };
  }, [stageRef]);

  useEffect(() => {
    instanceRef.current?.setOptions(options);
  });

  return (
    <>
      <canvas
        ref={sourceRef}
        data-bubble-source=""
        aria-hidden="true"
        inert
        // @ts-expect-error experimental html-in-canvas attribute
        layoutsubtree="true"
        style={{ position: "absolute", top: 0, left: 0, zIndex: -1 }}
      >
        <div
          ref={contentRef}
          style={{
            position: "relative",
            width: "100%",
            height: "100%",
            overflow: "hidden",
          }}
        >
          {children}
        </div>
      </canvas>
      <canvas
        ref={outputRef}
        data-bubble-lens=""
        aria-hidden="true"
        style={{
          display: "none",
          position: "absolute",
          top: 0,
          left: 0,
          pointerEvents: "none",
          transformOrigin: "0 0",
          willChange: "transform",
        }}
      />
    </>
  );
}
