"use client";

import { Pause, Play, X } from "lucide-react";
import type { StaticImageData } from "next/image";
import Image from "next/image";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import LogoFullDark from "@/assets/logo-full-dark.svg";
import LogoFull from "@/assets/logo-full.svg";
import { cn } from "@/lib/utils";

import { HardestQuestion } from "../components/details";
import { SEASON } from "../story/captions";
import { createDrawing, groundUnder, widthAt } from "./draw";
import type { DriveKeys, DriveWorld, Driver, TrackBuffer } from "./drive";
import {
  NO_KEYS,
  createDriveWorld,
  createDriver,
  createTrackBuffer,
} from "./drive";
import type { Engine, Scene } from "./engine";
import { createEngine } from "./engine";
import { LoadError } from "./gl";
import { golemState } from "./golem";
import type { Point } from "./lines";
import { clamp, ease, mix, viewOf } from "./math";
import type { PickKind } from "./pick";
import {
  clipSegmentToBuildings,
  createGolemCarrier,
  hitsSolid3D,
  inBuilding2D,
  pickAt,
  pxToNdc,
  rayOf,
} from "./pick";
import type { FilmFailure, FilmProps } from "./props";
import { paint, share, shareWords } from "./share";
import { createSharpness } from "./sharpness";
import type { SectionId, Timeline } from "./timeline";
import { createTimeline } from "./timeline";
import { tintOf } from "./tint";
import { expose } from "./tools";
import { createWalk } from "./walk";
import { describe, factOf, finished, summaryOf, times } from "./words";

/** Pixels that are drawn at most; a phone's screen has three times as many. */
const MAX_PIXELS = 740_000;
/** The camera hangs high above and little moves: that is cheap. */
const CALM_PIXELS = 1_400_000;
/** A picture that stands still is drawn once more, as sharp as the screen. */
const STILL_PIXELS = 3_300_000;
const STILL_AFTER = 180;
const SHARE_AFTER = 500;
/** Seconds of the way to another section, whatever lies between; and when several quick taps go further than one. */
const RUNS = 0.7;
const FAST = 0.3;
/** So soon after the last one, in milliseconds, a tap adds to it. */
const QUICK = 450;
/** Who goes back so soon after a calm picture wants the one before. */
const BACK = 0.6;
/** So often in a row the graphics may be lost before they have lasted `LASTS` milliseconds. */
const LOSSES = 3;
const LASTS = 2000;
/** Milliseconds after which a touch is no tap any more. */
const HOLDS = 230;
/** The words are dark on snow in the sun and pale on snow at night. */
const INK = [29, 41, 70];
const PALE = [236, 240, 248];
/** The colour round the picture changes in steps of so much, and not more often than after so many milliseconds. */
const SHADE = 3;
const SHADES = 80;
/** Hours that have a number beside their post. */
const LABELLED = [0, 6, 12, 18];
/** Pixels after which a touch draws in the snow. */
const DRAWS = 8;
/** Sections whose words are a number, in the order of the film. */
const FACTS = [
  "steps",
  "semester",
  "week",
  "whole",
  "quiz",
  "hours",
  "others",
  "answers",
  "rank",
] as const satisfies SectionId[];

interface Player {
  toggle: () => void;
  hold: (held: boolean) => void;
  go: (ahead: 1 | -1) => void;
  jump: (index: number) => void;
  start: () => void;
  /** A finger goes over the snow: places on the screen. */
  draw: (
    places: readonly (readonly [number, number])[],
    begins: boolean,
  ) => void;
  pick: (place: readonly [number, number]) => PickKind;
  hover: (place: readonly [number, number]) => void;
  grab: (place: readonly [number, number]) => void;
  moveGolem: (place: readonly [number, number]) => void;
  dropGolem: (place: readonly [number, number] | null) => void;
  clear: () => void;
  share: (text: string) => void;
  /** The picture at this address is the face of the one who walks. */
  face: (photos: readonly string[]) => void;
  enterDrive: () => void;
  exitDrive: () => void;
  isDriving: () => boolean;
  driveKeys: (keys: DriveKeys) => void;
  driveTouch: (throttle: number, steer: number) => void;
  driveTouchEnd: () => void;
}

const NO_PHOTOS: readonly string[] = [];

const colour = (value: readonly number[]) => `rgb(${value.join(" ")})`;
/** Until the sun is nearly gone, dark words are the ones to read. */
const byNight = (
  day: readonly number[],
  late: readonly number[],
  night: number,
) =>
  colour(
    day.map((value, k) =>
      Math.round(mix(value, late[k], ease(0.12, 0.42, night))),
    ),
  );

/** A phone gives no graphics to a page in the background. */
const onScreen = async () =>
  new Promise<void>((resolve) => {
    const look = () => {
      if (!document.hidden) {
        document.removeEventListener("visibilitychange", look);
        resolve();
      }
    };
    document.addEventListener("visibilitychange", look);
    look();
  });

function show(element: HTMLElement | null | undefined, opacity: number): void {
  if (element != null) {
    element.style.opacity = opacity.toFixed(3);
    element.style.visibility = opacity < 0.004 ? "hidden" : "visible";
  }
}

function write(element: Element | null | undefined, text: string): void {
  if (element != null && element.textContent !== text) {
    element.textContent = text;
  }
}

export function Film({
  semester,
  shareText,
  photos = NO_PHOTOS,
  onNumbers,
  onClose,
  onFail,
  onProgress,
  onTint,
  autoStart = false,
}: FilmProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const fadeRef = useRef<HTMLCanvasElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const hoursRef = useRef<HTMLDivElement>(null);
  const partRef = useRef<HTMLInputElement>(null);
  const playerRef = useRef<Player | null>(null);
  const touchRef = useRef<{
    timer: number;
    held: boolean;
    drawing: boolean;
    carrying: boolean;
    car: boolean;
    blocked: boolean;
    from: readonly [number, number];
  } | null>(null);
  const driveTouchRef = useRef<{
    id: number;
    x: number;
    y: number;
  } | null>(null);
  const driveKeysRef = useRef<DriveKeys>({ ...NO_KEYS });
  const tracksRef = useRef<TrackBuffer | null>(null);
  const driveWorldRef = useRef<{ walk: unknown; world: DriveWorld } | null>(
    null,
  );
  /** Whether somebody has drawn in the snow. */
  const [drawn, setDrawn] = useState(false);
  const [driving, setDriving] = useState(false);
  /** It is still there when the graphics were lost. */
  const drawing = useMemo(() => createDrawing(), []);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  /** Whether the film has left its opening picture. */
  const [begun, setBegun] = useState(false);
  /** Counts lost graphics contexts: each needs a new canvas. */
  const [canvases, setCanvases] = useState(0);
  /** Where the film was when the graphics were lost. */
  const lostAtRef = useRef<{
    time: number;
    idle: number;
    after: number;
    running: boolean;
  } | null>(null);
  const lossesRef = useRef(0);
  const shownRef = useRef(false);
  const fail = useEffectEvent((reason: FilmFailure) => {
    onFail(reason);
  });
  const reportProgress = useEffectEvent((progress: number) => {
    // Once it was there, it goes on after lost graphics without its opening.
    if (!shownRef.current) {
      shownRef.current = progress >= 1;
      onProgress?.(progress);
    }
  });
  const reportTint = useEffectEvent((tint: string) => {
    onTint?.(tint);
  });
  const wantsAutoStart = useEffectEvent(() => autoStart);
  const faceNow = useEffectEvent(() => photos);
  const walk = useMemo(() => createWalk(semester), [semester]);
  const parts = useMemo(
    () => createTimeline(walk, semester, 1).sections.map(({ id }) => id),
    [walk, semester],
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) {
      return;
    }
    // A canvas of its own, because a lost context cannot be used again.
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full opacity-0";
    canvas.setAttribute("aria-hidden", "true");
    stage.prepend(canvas);
    const calmly = matchMedia("(prefers-reduced-motion: reduce)");
    let stopped = false;
    const leaving = new AbortController();
    let frame = 0;
    let release = () => {
      stopped = true;
      leaving.abort();
      canvas.remove();
    };
    let whereNow = () => lostAtRef.current;
    let readyAt = Infinity;
    let tint: readonly number[] = [];
    let tintedAt = -Infinity;
    let lost = false;
    const lose = () => {
      if (stopped || lost) {
        return;
      }
      lost = true;
      lossesRef.current =
        performance.now() - readyAt > LASTS ? 1 : lossesRef.current + 1;
      if (lossesRef.current > LOSSES) {
        fail("lost");
        return;
      }
      lostAtRef.current = whereNow();
      // While driving they are hidden.
      show(wordsRef.current, 1);
      setDriving(false);
      setCanvases((value) => value + 1);
    };
    canvas.addEventListener("webglcontextlost", lose);
    const find = (name: string) =>
      stage.querySelector<HTMLElement>(`[data-words="${name}"]`);
    const blocks = new Map(parts.map((id) => [id, find(id)]));
    const opening = find("opening");
    const [askedWrong, askedRight] = [find("asked-wrong"), find("asked-right")];
    /** The first number of the question stands in the middle until there is a second one beside it. */
    const middle = (alone: boolean) => {
      const own = askedWrong?.parentElement;
      const line = own?.parentElement;
      if (own == null || line == null) {
        return;
      }
      const aside = alone
        ? line.offsetLeft +
          line.offsetWidth / 2 -
          (own.offsetLeft + own.offsetWidth / 2)
        : 0;
      own.style.translate = `${Math.round(aside).toString()}px`;
    };
    const bars = [...(barRef.current?.children ?? [])] as HTMLElement[];
    const labels = [...(hoursRef.current?.children ?? [])] as HTMLElement[];

    const start = async () => {
      reportProgress(0.2);
      const seenAssets = new Set<string>();
      let resourceObserver: PerformanceObserver | null = null;
      if (typeof PerformanceObserver !== "undefined") {
        try {
          resourceObserver = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.name.includes("/slady/")) {
                seenAssets.add(entry.name);
              }
            }
            reportProgress(0.2 + 0.72 * clamp(seenAssets.size / 11));
          });
          resourceObserver.observe({ type: "resource", buffered: true });
        } catch {
          resourceObserver = null;
        }
      }
      let engine: Engine;
      try {
        engine = await createEngine(canvas, walk, drawing, leaving.signal);
      } finally {
        resourceObserver?.disconnect();
      }
      if (stopped) {
        engine.dispose();
        return;
      }
      let aspect = stage.clientWidth / stage.clientHeight;
      let timeline: Timeline = createTimeline(walk, semester, aspect);
      const { sections, duration } = timeline;
      let dirty = true;
      let ink = "";
      /** The next picture does not follow the last one. */
      let jumped = true;
      // Shrinks when a phone cannot keep up.
      const sharpness = createSharpness();
      let still = false;
      let calm = false;
      let time = 0;
      /** Seconds on the opening picture, where nothing but light and wind moves. */
      let idle = 0;
      /** Seconds since the end, as long as something still moves. */
      let after = 0;
      let running = false;
      /** On the way to another section. */
      let run: {
        from: number;
        to: number;
        began: number;
        lasts: number;
        plays: boolean;
      } | null = null;
      let tapped = -Infinity;
      let before = 0;
      let moved = 0;
      let picture: Promise<Blob> | null = null;
      let pictureTimer = 0;
      const makePicture = async () =>
        paint(
          engine,
          (shape) => {
            // It is drawn on the same canvas: right after it the film needs its own picture again.
            dirty = true;
            return createTimeline(walk, semester, shape).scene(duration);
          },
          aspect < 1,
          LogoFullDark as StaticImageData,
          [SEASON, ...summaryOf(semester)],
          ink,
          getComputedStyle(stage).fontFamily,
        );
      const prepare = () => {
        picture = null;
        window.clearTimeout(pictureTimer);
        if (time < duration || running) {
          return;
        }
        pictureTimer = window.setTimeout(() => {
          picture ??= makePicture();
          picture.catch((error: unknown) => {
            console.error("film:", error);
          });
        }, SHARE_AFTER);
      };

      /** Numbers of the hours beside their posts. */
      const label = (scene: Scene, posts: [number, number][]) => {
        const { camera } = scene;
        const { right, up, forward, tanX, tanY } = viewOf(camera, aspect);
        const { clientWidth: width, clientHeight: height } = stage;
        for (const element of labels) {
          const hour = Number(element.dataset.hour);
          const [x, y] = posts[hour];
          const at = [x + 0.5 - camera.at[0], y - camera.at[1], -camera.at[2]];
          const [across, above, deep] = [right, up, forward].map(
            (axis) => at[0] * axis[0] + at[1] * axis[1] + at[2] * axis[2],
          );
          const px = (across / deep / tanX / 2 + 0.5) * width;
          const py = (0.5 - above / deep / tanY / 2) * height;
          element.style.translate = `${px.toFixed(1)}px calc(${py.toFixed(1)}px - 50%)`;
        }
      };
      /** The part of the film at this moment. */
      const indexAt = (moment: number) =>
        Math.max(
          0,
          sections.findLastIndex(({ from }) => moment >= from - 1e-3),
        );
      const place = (scene: Scene) => {
        const counts = timeline.counts(time);
        show(opening, 1 - ease(0, 0.35, time));
        for (const [index, { id, from, to, said }] of sections.entries()) {
          const ends =
            index === sections.length - 1 ? 0 : ease(to, to + 0.35, time);
          const shown =
            id === "semester"
              ? timeline.monthly(time)
              : ease(said, said + 0.45, time) * (1 - ends);
          const block = blocks.get(id);
          show(block, shown);
          if (shown > 0 && block != null) {
            const fact = factOf(id, semester, counts);
            if (fact !== null) {
              if (id === "semester") {
                write(block.querySelector("[data-above]"), fact.above ?? "");
              }
              write(block.querySelector("[data-figure]"), fact.figure);
              write(block.querySelector("[data-unit]"), fact.unit);
            }
          }
          const bar = bars.at(index)?.firstElementChild;
          if (bar instanceof HTMLElement) {
            bar.style.scale = `${clamp((time - from) / (to - from)).toFixed(4)} 1`;
          }
        }
        const { asked } = counts;
        show(askedWrong, asked.wrong > 0 ? 1 : 0);
        write(askedWrong, times(asked.wrong, "źle"));
        show(askedRight, asked.correct > 0 ? 1 : 0);
        write(askedRight, times(asked.correct, "dobrze"));
        middle(asked.wrong > 0 && asked.correct === 0);
        const hours = sections.find(({ id }) => id === "hours");
        const posts = walk.field.hours?.posts;
        if (hours !== undefined && posts !== undefined) {
          const seen =
            ease(hours.said - 0.6, hours.said, time) *
            (1 - ease(hours.to, hours.to + 0.35, time));
          show(hoursRef.current, seen);
          if (seen > 0) {
            label(scene, posts);
          }
        }
        ink = byNight(INK, PALE, scene.night);
        stage.style.setProperty("--ink", ink);
        const next = tintOf(scene);
        const now = performance.now();
        if (
          now - tintedAt > SHADES &&
          next.some((value, k) => Math.abs(value - (tint[k] ?? -99)) >= SHADE)
        ) {
          tint = next;
          tintedAt = now;
          stage.style.backgroundColor = colour(tint);
          reportTint(colour(tint));
        }
      };
      const resize = () => {
        const { clientWidth: width, clientHeight: height } = stage;
        if (width === 0 || height === 0) {
          return;
        }
        const pixels = still
          ? STILL_PIXELS
          : (calm ? CALM_PIXELS : MAX_PIXELS) * sharpness.quality ** 2;
        const scale = Math.min(
          window.devicePixelRatio,
          Math.sqrt(pixels / (width * height)),
        );
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        if (aspect !== width / height) {
          aspect = width / height;
          timeline = createTimeline(walk, semester, aspect);
        }
        dirty = true;
      };
      resize();
      const carrier = createGolemCarrier(walk.field.house);
      let driver: Driver | null = null;
      let lens: Scene["camera"] | null = null;
      let lastScene: Scene | null = null;
      let strokeEnd: Point | null = null;
      let strokeStopped = false;
      let reportedReady = false;
      const canPickCar = () =>
        driver === null && time >= duration && !running && run === null;
      const fadeCanvas = (ms = 420) => {
        const fade = fadeRef.current;
        const context = fade?.getContext("2d");
        if (fade != null && context != null) {
          fade.width = canvas.width;
          fade.height = canvas.height;
          if (lastScene !== null) {
            engine.render(lastScene);
          }
          context.drawImage(canvas, 0, 0);
          for (const animation of fade.getAnimations()) {
            animation.cancel();
          }
          fade.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: ms,
            easing: "ease-in-out",
          });
        }
      };
      const draw = () => {
        if (calm !== (driver === null && time >= timeline.climbs)) {
          calm = !calm;
          resize();
          dirty = false;
        }
        const nowSec = performance.now() / 1000;
        const raw = timeline.scene(time, idle, after);
        const tracks =
          tracksRef.current !== null && tracksRef.current.count > 0
            ? tracksRef.current
            : null;
        const scene: Scene =
          driver === null
            ? tracks === null
              ? {
                  ...raw,
                  golem: carrier.apply(raw.golem, nowSec),
                }
              : {
                  ...raw,
                  golem: carrier.apply(raw.golem, nowSec),
                  tracks,
                }
            : {
                ...raw,
                camera: driver.camera(),
                golem: carrier.apply(raw.golem, nowSec),
                drive: driver.car(),
                tracks,
              };
        lastScene = scene;
        lens = scene.camera;
        const waits = time === 0;
        const acts = after > 0 && after < timeline.after;
        engine.render(
          scene,
          driver === null &&
            (running || waits || acts) &&
            !jumped &&
            run === null
            ? (seconds) => {
                const nextRaw = timeline.scene(
                  waits || acts ? time : time + seconds,
                  waits ? idle + seconds : idle,
                  acts ? after + seconds : after,
                );
                return {
                  ...nextRaw,
                  golem: carrier.apply(nextRaw.golem, nowSec + seconds, true),
                  ...(tracks === null ? {} : { tracks }),
                };
              }
            : null,
        );
        // Seen from its first picture on: before that it is black. At once and not softly: it lies
        // under the still picture, and with both half there one would see the background through them.
        canvas.style.opacity = "1";
        if (!reportedReady) {
          reportedReady = true;
          reportProgress(1);
        }
        jumped = false;
        place(scene);
        if (driver !== null) {
          show(wordsRef.current, driver.uiOpacity());
        }
        if (partRef.current !== null) {
          partRef.current.value = indexAt(run?.to ?? time).toString();
        }
      };
      const setRunning = (value: boolean) => {
        running = value;
        before = performance.now();
        setPlaying(value);
        if (value) {
          setBegun(true);
        }
        prepare();
      };
      const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        const late = Math.max(0, now - before);
        if (driver !== null) {
          if (!document.hidden) {
            if (sharpness.took(late, 24)) {
              resize();
            }
            const dtSec = Math.min(0.08, late / 1000);
            if (after < timeline.after && !calmly.matches) {
              after = Math.min(timeline.after, after + dtSec);
            }
            const gPos =
              lastScene === null ? null : golemState(lastScene.golem).at;
            driver.step(dtSec, aspect, gPos, (pushX, pushY) => {
              if (lastScene !== null) {
                carrier.bump(lastScene.golem, now / 1000, pushX, pushY);
              }
            });
            if (!driver.active) {
              driver = null;
              setDriving(false);
              show(wordsRef.current, 1);
              jumped = true;
              prepare();
            }
            dirty = true;
          }
        } else if (run !== null) {
          const part = clamp((now - run.began) / 1000 / run.lasts);
          // Evenly, only not from a standstill.
          time = mix(
            run.from,
            run.to,
            mix(part, part * part * (3 - 2 * part), 0.5),
          );
          if (part >= 1) {
            time = run.to;
            const { plays } = run;
            run = null;
            setRunning(plays);
          }
          dirty = true;
        } else if (running) {
          if (sharpness.took(late, 22)) {
            resize();
          }
          time += Math.min(0.1, late / 1000);
          if (time >= duration) {
            time = duration;
            setRunning(false);
          }
          dirty = true;
        } else if (time === 0 && !calmly.matches && now - moved > 30) {
          // The opening waits as long as one likes: snow drifts, the light moves.
          idle += Math.min(0.1, (now - moved) / 1000);
          dirty = true;
        } else if (
          time >= duration &&
          after < timeline.after &&
          !calmly.matches &&
          now - moved > 15
        ) {
          after = Math.min(
            timeline.after,
            after + Math.min(0.1, (now - moved) / 1000),
          );
          dirty = true;
        } else if (carrier.isActive(now / 1000) && now - moved > 15) {
          dirty = true;
        }
        before = now;
        if (dirty) {
          if (still) {
            still = false;
            resize();
          }
          dirty = false;
          moved = now;
          draw();
        } else if (
          !still &&
          !running &&
          driver === null &&
          now - moved > STILL_AFTER
        ) {
          still = true;
          resize();
          dirty = false;
          draw();
        }
      };
      /** To a moment; for a video also so long after the opening or the end was reached. */
      const seek = (seconds: number, waited = 0, stayed = 0) => {
        if (driver !== null) {
          driver = null;
          setDriving(false);
          show(wordsRef.current, 1);
        }
        if (Math.abs(seconds - time) > 0.5) {
          carrier.reset();
        }
        time = clamp(seconds, 0, duration);
        run = null;
        idle = waited;
        after = stayed;
        jumped = true;
        dirty = true;
        if (time > 0) {
          setBegun(true);
        }
        prepare();
      };
      /** For people who want no motion: from one still picture softly to the next. */
      const fadeTo = (seconds: number) => {
        const fade = fadeRef.current;
        const context = fade?.getContext("2d");
        if (fade != null && context != null) {
          fade.width = canvas.width;
          fade.height = canvas.height;
          engine.render(timeline.scene(time, idle, after));
          context.drawImage(canvas, 0, 0);
          for (const animation of fade.getAnimations()) {
            animation.cancel();
          }
          fade.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 600,
            easing: "ease-in-out",
          });
        }
        setBegun(true);
        seek(seconds);
      };
      /** The calm picture of a section, with all that it says. */
      const restOf = (index: number) => {
        const { id, calm: rests } = sections[index];
        return id === "night" ? duration : rests + 0.1;
      };
      const runTo = (to: number, plays: boolean, lasts = RUNS) => {
        window.clearTimeout(pictureTimer);
        after = 0;
        run = { from: time, to, began: performance.now(), lasts, plays };
      };
      const jump = (index: number, lasts = RUNS) => {
        const section = sections[clamp(index, 0, sections.length - 1)];
        if (calmly.matches) {
          fadeTo(restOf(clamp(index, 0, sections.length - 1)));
          return;
        }
        // The first one begins just after the opening picture.
        const to =
          index >= sections.length ? duration : Math.max(0.36, section.from);
        runTo(to, to < duration, lasts);
      };
      const begin = () => {
        if (tracksRef.current !== null && tracksRef.current.count > 0) {
          tracksRef.current.clear();
        }
        if (calmly.matches) {
          jump(0);
          return;
        }
        if (time > 0) {
          seek(0);
        }
        setRunning(true);
      };
      const go = (ahead: 1 | -1) => {
        const now = performance.now();
        const quick = now - tapped < QUICK;
        tapped = now;
        // Whoever taps again at once means the place to which the last tap leads.
        const there = run?.to ?? time;
        const lasts = quick ? FAST : RUNS;
        if (there === 0 && ahead === -1) {
          return;
        }
        if (time === 0) {
          if (ahead === 1) {
            begin();
          }
          return;
        }
        if (ahead === 1) {
          if (there < duration) {
            jump(there === 0 ? 0 : indexAt(there) + 1, lasts);
          }
          return;
        }
        // Back to the last picture on which everything was said; there it stays.
        const back = sections.findLastIndex(
          (_, one) => restOf(one) < there - BACK,
        );
        if (calmly.matches) {
          if (back !== -1) {
            fadeTo(restOf(back));
          }
          return;
        }
        runTo(back === -1 ? 0 : restOf(back), false, lasts);
      };
      /** Nothing waits for it: until it is there, they have a face of their own. */
      const face = (urls: readonly string[]) => {
        void engine.photo(urls).then((fresh) => {
          dirty ||= fresh;
        });
      };
      face(faceNow());
      frame = requestAnimationFrame(tick);
      const observer = new ResizeObserver(() => {
        resize();
        prepare();
      });
      observer.observe(stage);
      let resume = false;
      /** Whoever goes to another tab finds the film where they left it, and lets it go on themselves. */
      const leave = () => {
        if (!document.hidden) {
          return;
        }
        if (driver !== null) {
          driver.clearInputs();
          driveKeysRef.current = { ...NO_KEYS };
          driveTouchRef.current = null;
          return;
        }
        resume = false;
        if (run !== null) {
          run = { ...run, plays: false };
        } else if (running) {
          setRunning(false);
        }
      };
      document.addEventListener("visibilitychange", leave);
      playerRef.current = {
        toggle: () => {
          if (time === 0 || time >= duration) {
            begin();
          } else {
            run = null;
            setRunning(!running);
          }
        },
        hold: (value) => {
          if (value) {
            resume = run === null ? running : run.plays;
            if (run !== null) {
              time = run.to;
              run = null;
              dirty = true;
            }
            if (running) {
              setRunning(false);
            }
          } else if (resume) {
            resume = false;
            setRunning(true);
          }
        },
        go,
        jump,
        start: begin,
        draw: (places, begins) => {
          if (lens === null) {
            return;
          }
          if (begins) {
            drawing.lift();
            strokeEnd = null;
            strokeStopped = false;
          }
          if (strokeStopped) {
            return;
          }
          const rect = stage.getBoundingClientRect();
          const viewport = { width: rect.width, height: rect.height };
          const points: Point[] = [];
          for (const [x, y] of places) {
            const ndc = pxToNdc(viewport, [x - rect.left, y - rect.top]);
            const ground = groundUnder(lens, aspect, ndc, walk.field);
            if (ground === null) {
              strokeStopped = true;
              break;
            }
            const { from, direction } = rayOf(lens, aspect, ndc);
            const reach = Math.hypot(
              ground[0] - from[0],
              ground[1] - from[1],
              -from[2],
            );
            const hit3D =
              hitsSolid3D(
                from,
                direction,
                reach,
                walk.field.house,
                walk.village,
              ) !== null;
            if (strokeEnd === null) {
              if (
                hit3D ||
                inBuilding2D(ground, walk.field.house, walk.village)
              ) {
                strokeStopped = true;
                break;
              }
              points.push(ground);
              strokeEnd = ground;
            } else {
              const clipped = clipSegmentToBuildings(
                strokeEnd,
                ground,
                walk.field.house,
                walk.village,
              );
              if (clipped.hit) {
                points.push(clipped.end);
                strokeStopped = true;
                break;
              }
              if (hit3D) {
                strokeStopped = true;
                break;
              }
              points.push(ground);
              strokeEnd = ground;
            }
          }
          if (points.length > 0) {
            drawing.draw(points, widthAt(lens));
            setDrawn(!drawing.empty);
            dirty = true;
            prepare();
          }
          if (strokeStopped) {
            drawing.lift();
          }
        },
        pick: ([x, y]) => {
          if (lastScene === null) {
            return "snow";
          }
          const rect = stage.getBoundingClientRect();
          return pickAt(
            lastScene,
            walk,
            aspect,
            { width: rect.width, height: rect.height },
            [x - rect.left, y - rect.top],
            canPickCar(),
          );
        },
        hover: ([x, y]) => {
          if (driver !== null) {
            stage.style.cursor = "";
            return;
          }
          if (carrier.isCarried()) {
            stage.style.cursor = "grabbing";
            return;
          }
          if (lastScene === null) {
            stage.style.cursor = "";
            return;
          }
          const rect = stage.getBoundingClientRect();
          const kind = pickAt(
            lastScene,
            walk,
            aspect,
            { width: rect.width, height: rect.height },
            [x - rect.left, y - rect.top],
            canPickCar(),
          );
          stage.style.cursor =
            kind === "golem" ? "grab" : kind === "car" ? "pointer" : "";
        },
        grab: ([x, y]) => {
          if (lastScene === null || lens === null) {
            return;
          }
          const nowSec = performance.now() / 1000;
          const rect = stage.getBoundingClientRect();
          const ndc = pxToNdc({ width: rect.width, height: rect.height }, [
            x - rect.left,
            y - rect.top,
          ]);
          carrier.grab(
            lastScene.golem,
            nowSec,
            groundUnder(lens, aspect, ndc, walk.field),
          );
          stage.style.cursor = "grabbing";
          dirty = true;
        },
        moveGolem: ([x, y]) => {
          if (lens === null) {
            return;
          }
          const rect = stage.getBoundingClientRect();
          const ndc = pxToNdc({ width: rect.width, height: rect.height }, [
            x - rect.left,
            y - rect.top,
          ]);
          const ground = groundUnder(lens, aspect, ndc, walk.field);
          if (ground !== null) {
            carrier.drag(ground, performance.now() / 1000);
            dirty = true;
          }
        },
        dropGolem: (spot) => {
          let ground: Point | null = null;
          if (spot !== null && lens !== null) {
            const rect = stage.getBoundingClientRect();
            const ndc = pxToNdc({ width: rect.width, height: rect.height }, [
              spot[0] - rect.left,
              spot[1] - rect.top,
            ]);
            ground = groundUnder(lens, aspect, ndc, walk.field);
          }
          carrier.release(ground, performance.now() / 1000);
          stage.style.cursor = "";
          dirty = true;
          prepare();
        },
        clear: () => {
          drawing.clear();
          setDrawn(false);
          dirty = true;
          prepare();
        },
        share: (text) => {
          // Who is faster than the timer does not have to wait for it.
          window.clearTimeout(pictureTimer);
          picture ??= makePicture();
          picture
            .then(
              async (blob) => share(blob, text),
              // Without a picture there are still the words.
              async () => shareWords(text),
            )
            .catch((error: unknown) => {
              console.error("film:", error);
            });
        },
        face,
        enterDrive: () => {
          if (!canPickCar() || lastScene === null) {
            return;
          }
          window.clearTimeout(pictureTimer);
          stage.style.cursor = "";
          tracksRef.current ??= createTrackBuffer();
          if (driveWorldRef.current?.walk !== walk) {
            driveWorldRef.current = { walk, world: createDriveWorld(walk) };
          }
          const reduced = calmly.matches;
          if (reduced) {
            fadeCanvas(420);
          }
          driver = createDriver(
            walk,
            driveWorldRef.current.world,
            tracksRef.current,
            aspect,
            lastScene.camera,
            reduced,
          );
          driveKeysRef.current = { ...NO_KEYS };
          driveTouchRef.current = null;
          setDriving(true);
          before = performance.now();
          dirty = true;
        },
        exitDrive: () => {
          if (
            driver === null ||
            driver.phase === "leaving" ||
            driver.phase === "done"
          ) {
            return;
          }
          driveKeysRef.current = { ...NO_KEYS };
          driveTouchRef.current = null;
          const endCam = timeline.scene(duration, idle, after).camera;
          const reduced = calmly.matches;
          if (reduced) {
            fadeCanvas(420);
          }
          driver.leave(endCam, reduced);
          if (!driver.active) {
            driver = null;
            setDriving(false);
            show(wordsRef.current, 1);
            jumped = true;
            prepare();
          }
          before = performance.now();
          dirty = true;
        },
        isDriving: () => driver !== null,
        driveKeys: (next) => {
          driver?.setKeys(next);
        },
        driveTouch: (throttle, steer) => {
          driver?.setTouch(throttle, steer);
        },
        driveTouchEnd: () => {
          driver?.clearInputs();
        },
      };
      const close = expose({
        ready: true,
        duration,
        get time() {
          return time;
        },
        seek,
        play: () => {
          setRunning(true);
        },
        pause: () => {
          setRunning(false);
        },
        inside: {
          engine,
          get timeline() {
            return timeline;
          },
          get drive() {
            return driver === null
              ? null
              : {
                  phase: driver.phase,
                  car: driver.car(),
                  camera: driver.camera(),
                  tracks: tracksRef.current?.count ?? 0,
                };
          },
        },
      });
      whereNow = () => ({ time, idle, after, running });
      const lostAt = lostAtRef.current;
      lostAtRef.current = null;
      setDrawn(!drawing.empty);
      if (lostAt !== null) {
        seek(lostAt.time, lostAt.idle, lostAt.after);
        setRunning(lostAt.running);
      }
      readyAt = performance.now();
      setReady(true);
      if (wantsAutoStart() && lostAt === null) {
        begin();
      }
      release = () => {
        stopped = true;
        cancelAnimationFrame(frame);
        window.clearTimeout(pictureTimer);
        observer.disconnect();
        document.removeEventListener("visibilitychange", leave);
        engine.dispose();
        canvas.remove();
        playerRef.current = null;
        close?.();
      };
    };
    // Of two mounts in a row only the second one needs an engine.
    const waited = canvases > 0 ? onScreen() : Promise.resolve();
    const started = waited.then(async () => (stopped ? undefined : start()));
    started.catch((error: unknown) => {
      const gl = canvas.getContext("webgl2");
      // What fails because the graphics are lost comes before the event that says so.
      if (!stopped && gl?.isContextLost() === true) {
        lose();
        return;
      }
      lost = true;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      if (stopped) {
        return;
      }
      console.error("film:", error);
      fail(
        error instanceof LoadError
          ? "offline"
          : canvases === 0
            ? "missing"
            : "lost",
      );
    });
    return () => {
      release();
    };
  }, [semester, walk, parts, canvases, drawing]);

  useEffect(() => {
    playerRef.current?.face(photos);
  }, [photos]);

  useEffect(() => {
    const keyField = (code: string, key: string): keyof DriveKeys | null => {
      if (code === "ArrowUp" || code === "KeyW" || key === "ArrowUp") {
        return "up";
      }
      if (code === "ArrowDown" || code === "KeyS" || key === "ArrowDown") {
        return "down";
      }
      if (code === "ArrowLeft" || code === "KeyA" || key === "ArrowLeft") {
        return "left";
      }
      if (code === "ArrowRight" || code === "KeyD" || key === "ArrowRight") {
        return "right";
      }
      if (code === "Space" || key === " ") {
        return "brake";
      }
      if (key === "Shift") {
        return "fast";
      }
      return null;
    };
    const press = (event: KeyboardEvent) => {
      const { target, key, code } = event;
      const player = playerRef.current;
      const onControl =
        target instanceof Element && target.closest("button,input,a") !== null;
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (player === null) {
        // Between lost graphics and new ones; before the first picture the stage listens.
        if (key === "Escape" && shownRef.current) {
          onClose();
        }
        return;
      }
      if (player.isDriving()) {
        if (key === "Escape") {
          player.exitDrive();
          event.preventDefault();
          return;
        }
        const field = keyField(code, key);
        if (field !== null) {
          driveKeysRef.current[field] = true;
          player.driveKeys(driveKeysRef.current);
          event.preventDefault();
        }
        return;
      }
      if (key === "Escape") {
        onClose();
      } else if (target instanceof HTMLInputElement) {
        // The parts of the film have arrow keys of their own.
        return;
      } else if (key === "ArrowRight" || key === "ArrowLeft") {
        player.go(key === "ArrowRight" ? 1 : -1);
      } else if (key === " " && !onControl) {
        player.toggle();
      } else {
        return;
      }
      event.preventDefault();
    };
    const releaseKey = (event: KeyboardEvent) => {
      const player = playerRef.current;
      if (player?.isDriving() !== true) {
        return;
      }
      const field = keyField(event.code, event.key);
      if (field !== null) {
        driveKeysRef.current[field] = false;
        player.driveKeys(driveKeysRef.current);
      }
    };
    const clearDrive = () => {
      driveKeysRef.current = { ...NO_KEYS };
      driveTouchRef.current = null;
      if (playerRef.current?.isDriving() === true) {
        playerRef.current.driveTouchEnd();
      }
    };
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", releaseKey);
    window.addEventListener("blur", clearDrive);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", releaseKey);
      window.removeEventListener("blur", clearDrive);
    };
  }, [onClose]);

  const letGo = (event: React.PointerEvent<HTMLElement>, taps: boolean) => {
    if (!event.isPrimary) {
      return;
    }
    const driveTouch = driveTouchRef.current;
    if (driveTouch !== null && driveTouch.id === event.pointerId) {
      driveTouchRef.current = null;
      playerRef.current?.driveTouchEnd();
      return;
    }
    const touch = touchRef.current;
    touchRef.current = null;
    if (touch === null) {
      return;
    }
    window.clearTimeout(touch.timer);
    if (touch.car) {
      if (
        taps &&
        Math.hypot(
          event.clientX - touch.from[0],
          event.clientY - touch.from[1],
        ) < 18
      ) {
        playerRef.current?.enterDrive();
      }
      return;
    }
    if (touch.carrying) {
      playerRef.current?.dropGolem(
        taps ? [event.clientX, event.clientY] : null,
      );
      playerRef.current?.hold(false);
      if (event.pointerType !== "touch") {
        playerRef.current?.hover([event.clientX, event.clientY]);
      }
      return;
    }
    if (touch.held || touch.drawing) {
      playerRef.current?.hold(false);
    } else if (taps && begun) {
      const { left, width } = event.currentTarget.getBoundingClientRect();
      playerRef.current?.go((event.clientX - left) / width < 0.33 ? -1 : 1);
    }
  };

  const button =
    "rounded-full bg-[#f3efe6] px-8 py-3 text-lg font-semibold text-[#1d2942] shadow-[0_2px_16px_rgba(20,30,55,.3)] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-(--ink) [@media(max-height:480px)]:py-1.5 [@media(max-height:480px)]:text-base";
  const quiet =
    "rounded-sm py-2 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--ink) [@media(max-height:480px)]:py-1";
  const block =
    "pointer-events-none grid content-start justify-items-center gap-0.5 opacity-0 [grid-area:1/1] [@media(max-height:480px)]:gap-0";
  const small =
    "text-xl leading-tight font-medium text-balance landscape:text-2xl [@media(max-height:480px)]:text-lg [@media(max-height:480px)]:leading-tight";
  const figure =
    "flex flex-wrap items-baseline justify-center gap-x-2.5 leading-none";
  const large =
    "text-[2.9rem] font-semibold tabular-nums landscape:text-[3.6rem] [@media(max-height:480px)]:text-[2.1rem]";
  /** A word in the place of a number. */
  const name =
    "text-[2.2rem] font-semibold landscape:text-[3.2rem] [@media(max-height:480px)]:text-[1.9rem]";
  const unit =
    "text-2xl leading-tight font-medium landscape:text-3xl [@media(max-height:480px)]:text-xl";
  const logo = "h-9 w-auto landscape:h-11 [@media(max-height:480px)]:h-7";
  const round =
    "grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-(--ink)";
  const whole = finished(semester);

  return (
    <div
      ref={stageRef}
      className="absolute inset-0 touch-none overflow-hidden bg-[#e9e7e2] text-(--ink) select-none"
      style={{ "--ink": "rgb(29 41 70)" } as React.CSSProperties}
      onPointerDown={(event) => {
        const { target } = event;
        if (
          !ready ||
          // A second finger changes nothing.
          !event.isPrimary ||
          event.button !== 0 ||
          (target instanceof Element && target.closest("button,input") !== null)
        ) {
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        if (playerRef.current?.isDriving() === true) {
          driveTouchRef.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
          playerRef.current.driveTouch(0, 0);
          return;
        }
        const from = [event.clientX, event.clientY] as const;
        const kind = playerRef.current?.pick(from) ?? "snow";
        if (kind === "golem") {
          playerRef.current?.hold(true);
          playerRef.current?.grab(from);
          touchRef.current = {
            held: false,
            drawing: false,
            carrying: true,
            car: false,
            blocked: false,
            from,
            timer: 0,
          };
          return;
        }
        if (kind === "car") {
          touchRef.current = {
            held: false,
            drawing: false,
            carrying: false,
            car: true,
            blocked: true,
            from,
            timer: 0,
          };
          return;
        }
        const touch = {
          held: false,
          drawing: false,
          carrying: false,
          car: false,
          blocked: kind === "blocked",
          from,
          timer: window.setTimeout(() => {
            touch.held = true;
            playerRef.current?.hold(true);
          }, HOLDS),
        };
        touchRef.current = touch;
      }}
      onPointerMove={(event) => {
        const player = playerRef.current;
        if (player === null) {
          return;
        }
        const driveTouch = driveTouchRef.current;
        if (driveTouch !== null) {
          if (driveTouch.id === event.pointerId) {
            const dx = event.clientX - driveTouch.x;
            const dy = driveTouch.y - event.clientY;
            const axis = (delta: number) => {
              const mag = Math.max(0, Math.abs(delta) - 8) / 52;
              return Math.sign(delta) * clamp(mag, 0, 1);
            };
            player.driveTouch(axis(dy), axis(dx));
          }
          return;
        }
        if (player.isDriving() || !event.isPrimary) {
          return;
        }
        const touch = touchRef.current;
        if (touch === null) {
          if (event.pointerType !== "touch") {
            player.hover([event.clientX, event.clientY]);
          }
          return;
        }
        if (touch.carrying) {
          player.moveGolem([event.clientX, event.clientY]);
          return;
        }
        if (touch.blocked) {
          return;
        }
        const { from } = touch;
        const begins = !touch.drawing;
        if (begins) {
          if (
            Math.hypot(event.clientX - from[0], event.clientY - from[1]) < DRAWS
          ) {
            return;
          }
          // The film rests while somebody draws.
          window.clearTimeout(touch.timer);
          touch.drawing = true;
          if (!touch.held) {
            player.hold(true);
          }
        }
        // Older browsers do not have it, nor do pages without https.
        const between =
          "getCoalescedEvents" in event.nativeEvent
            ? event.nativeEvent.getCoalescedEvents()
            : [];
        const moves = between.map(
          ({ clientX, clientY }) => [clientX, clientY] as const,
        );
        player.draw(
          [
            ...(begins ? [from] : []),
            ...(moves.length > 0
              ? moves
              : [[event.clientX, event.clientY] as const]),
          ],
          begins,
        );
      }}
      onPointerUp={(event) => {
        letGo(event, true);
      }}
      onPointerCancel={(event) => {
        letGo(event, false);
      }}
    >
      <canvas
        ref={fadeRef}
        className="pointer-events-none absolute inset-0 size-full opacity-0"
        aria-hidden="true"
      />
      <p className="sr-only">{describe(semester)}</p>

      <div
        ref={hoursRef}
        className="pointer-events-none invisible opacity-0"
        aria-hidden="true"
      >
        {semester.peakHour === null
          ? null
          : [
              ...LABELLED.filter(
                (hour) => Math.abs(hour - (semester.peakHour ?? 0)) > 1,
              ).map((hour) => (
                <span
                  key={hour}
                  data-hour={hour}
                  className="absolute top-0 left-0 text-[1.0625rem] leading-none font-medium tabular-nums landscape:text-lg"
                >
                  {hour}
                </span>
              )),
              <span
                key="peak"
                data-hour={semester.peakHour}
                className="absolute top-0 left-0 text-xl leading-none font-bold tabular-nums landscape:text-2xl [@media(max-height:480px)]:text-lg"
              >
                {semester.peakHour}
              </span>,
            ]}
      </div>

      <div
        ref={wordsRef}
        inert={driving}
        className={cn(
          "absolute inset-x-[6%] top-[64%] bottom-[max(1rem,env(safe-area-inset-bottom))] grid content-start justify-items-center text-center landscape:top-[70%] [@media(max-height:480px)]:top-[66%]",
          driving && "pointer-events-none",
        )}
      >
        {FACTS.filter((id) => parts.includes(id)).map((id) => {
          const fact = factOf(id, semester, whole);
          return fact === null ? null : (
            // Upright, the lane passes on the right of these words.
            <p
              key={id}
              data-words={id}
              className={cn(
                block,
                // The lane is beside these words.
                id === "hours" && "portrait:mr-[20vw]",
                id === "others" && "portrait:mr-[34vw] portrait:max-w-[56vw]",
                id === "rank" &&
                  "mr-[14vw] portrait:mr-[36vw] portrait:max-w-[56vw]",
              )}
            >
              {fact.above === undefined ? null : (
                <span
                  data-above=""
                  className={id === "rank" || id === "semester" ? unit : small}
                >
                  {fact.above}
                </span>
              )}
              <span className={figure}>
                <span
                  data-figure=""
                  className={
                    id === "rank" && semester.rankBand === null ? name : large
                  }
                >
                  {fact.figure}
                </span>
                {fact.unit === "" ? null : (
                  <span data-unit="" className={unit}>
                    {fact.unit}
                  </span>
                )}
              </span>
              {fact.below === undefined ? null : (
                <span
                  className={
                    id === "rank"
                      ? unit
                      : cn(
                          small,
                          "line-clamp-3 wrap-anywhere transition-opacity duration-300",
                        )
                  }
                >
                  {fact.below}
                </span>
              )}
            </p>
          );
        })}
        {semester.hardest === null ? null : (
          <div data-words="question" className={cn(block, "w-full gap-3")}>
            <HardestQuestion
              hardest={semester.hardest}
              className="line-clamp-6 text-xl leading-snug font-medium text-balance landscape:line-clamp-4 landscape:max-w-[24rem] landscape:text-2xl [&_figcaption]:hidden [&_img]:mx-auto [&_img]:max-h-[14dvh] [@media(max-height:480px)]:line-clamp-2 [@media(max-height:480px)]:text-xl"
            />
            <p className="flex flex-wrap justify-center gap-x-6 text-2xl font-semibold tabular-nums landscape:text-3xl [@media(max-height:480px)]:text-xl">
              {/* Each has the room of its last number from the beginning, so that nothing moves while they count. */}
              <span className="grid transition-[translate] duration-500 ease-out motion-reduce:transition-none">
                <span className="invisible [grid-area:1/1]">
                  {times(semester.hardest.wrong, "źle")}
                </span>
                <span data-words="asked-wrong" className="[grid-area:1/1]" />
              </span>
              {semester.hardest.correct === 0 ? null : (
                <span className="grid">
                  <span className="invisible [grid-area:1/1]">
                    {times(semester.hardest.correct, "dobrze")}
                  </span>
                  {/* The other one makes room for it first. */}
                  <span
                    data-words="asked-right"
                    className="transition-opacity delay-200 duration-200 [grid-area:1/1]"
                  />
                </span>
              )}
            </p>
          </div>
        )}

        <div
          data-words="opening"
          className="grid content-start justify-items-center gap-4 [grid-area:1/1] [@media(max-height:480px)]:gap-1.5"
        >
          <Image
            src={LogoFull as StaticImageData}
            alt="Testownik"
            className={logo}
          />
          <h1 className={cn(unit, "leading-snug font-semibold")}>{SEASON}</h1>
          <div className="mt-1 grid items-center justify-items-center gap-x-9 gap-y-2 landscape:grid-cols-[1fr_auto_1fr] portrait:[@media(max-height:600px)]:-mt-1 portrait:[@media(max-height:600px)]:gap-y-0.5">
            <button
              type="button"
              className={cn(
                button,
                "transition-opacity disabled:opacity-40 landscape:col-start-2",
              )}
              disabled={!ready}
              onClick={() => {
                playerRef.current?.start();
              }}
            >
              Zobacz
            </button>
            <button
              type="button"
              className={cn(
                quiet,
                "text-lg font-medium landscape:justify-self-start",
              )}
              onClick={onNumbers}
            >
              Wszystkie liczby
            </button>
          </div>
        </div>

        <div
          data-words="night"
          className="invisible grid justify-items-center gap-x-10 gap-y-3 opacity-0 [grid-area:1/1] [@media(max-height:480px)]:gap-y-0.5"
        >
          <div className="grid justify-items-center gap-1 landscape:flex landscape:items-center landscape:gap-5">
            <Image
              src={LogoFullDark as StaticImageData}
              alt="Testownik"
              className={cn(logo, "h-8 landscape:h-9")}
            />
            <p className={small}>{SEASON}</p>
          </div>
          <p
            className={cn(
              small,
              "text-[1.35rem] font-semibold landscape:text-[1.7rem]",
            )}
          >
            {summaryOf(semester).map((part, index, { length }) => (
              <span key={part} className="inline-block whitespace-nowrap">
                {part}
                {index < length - 1 ? ",\u00A0" : ""}
              </span>
            ))}
          </p>
          <div className="mt-1 grid items-center justify-items-center gap-x-9 gap-y-1 landscape:grid-flow-col">
            <button
              type="button"
              className={cn(button, "landscape:order-2")}
              onClick={() => {
                playerRef.current?.share(shareText);
              }}
            >
              Udostępnij
            </button>
            <div className="flex justify-center gap-7 text-lg font-medium landscape:contents">
              <button
                type="button"
                className={cn(quiet, "landscape:order-1")}
                onClick={() => {
                  playerRef.current?.start();
                }}
              >
                Jeszcze raz
              </button>
              <button
                type="button"
                className={cn(quiet, "landscape:order-3")}
                onClick={onNumbers}
              >
                Wszystkie liczby
              </button>
              {playing ? null : (
                // The car itself needs a pointer.
                <button
                  type="button"
                  className={cn(quiet, "sr-only focus-visible:not-sr-only")}
                  onClick={() => {
                    playerRef.current?.enterDrive();
                  }}
                >
                  Wsiądź do auta
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 top-[max(.6rem,env(safe-area-inset-top))] px-3">
        <div
          className={cn(
            "relative transition-opacity duration-300 focus-within:[&_[data-bars]]:outline-2",
            begun && !driving ? "opacity-100" : "invisible opacity-0",
          )}
        >
          <div
            ref={barRef}
            data-bars=""
            className="flex gap-1 rounded-full outline-offset-4 outline-(--ink)"
            aria-hidden="true"
          >
            {parts.map((id) => (
              <span
                key={id}
                className="h-[3px] flex-1 overflow-hidden rounded-full bg-(--ink)/25"
              >
                <span className="block h-full origin-left scale-x-0 bg-(--ink)" />
              </span>
            ))}
          </div>
          <input
            ref={partRef}
            type="range"
            min={0}
            max={parts.length - 1}
            step={1}
            defaultValue={0}
            aria-label="Część filmu"
            className="sr-only"
            onChange={(event) => {
              playerRef.current?.jump(event.target.valueAsNumber);
            }}
          />
        </div>
        <div className="flex justify-end">
          {drawn && !driving ? (
            <button
              type="button"
              className={cn(quiet, "mr-auto px-1 text-lg font-medium")}
              onClick={() => {
                playerRef.current?.clear();
              }}
            >
              Wyczyść
            </button>
          ) : null}
          {begun && !driving ? (
            <button
              type="button"
              className={round}
              aria-label={playing ? "Zatrzymaj" : "Odtwórz"}
              onClick={() => {
                playerRef.current?.toggle();
              }}
            >
              {playing ? (
                <Pause className="size-5" />
              ) : (
                <Play className="size-5" />
              )}
            </button>
          ) : null}
          <button
            type="button"
            className={round}
            aria-label={driving ? "Wyjdź z auta" : "Zamknij"}
            onClick={() => {
              if (playerRef.current?.isDriving() === true) {
                playerRef.current.exitDrive();
              } else {
                onClose();
              }
            }}
          >
            <X className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
