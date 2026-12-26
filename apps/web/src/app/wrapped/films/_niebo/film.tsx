"use client";

import { Pause, Play, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import type { FilmProps } from "../_film";
import { titles } from "./fonts";
import { createPlan } from "./plan";
import { Player } from "./player";
import { Renderer } from "./renderer";
import { sharePicture } from "./share";
import { createSky } from "./stars";
import { smooth } from "./vector";
import {
  answersText,
  blocks,
  counter,
  createLines,
  questionPlace,
} from "./words";
import type { Place } from "./words";

// Formulas need a large library; most of the film does not.
const MarkdownRenderer = dynamic(async () =>
  import("@/components/markdown-renderer").then(
    (module) => module.MarkdownRenderer,
  ),
);

/** Puts words where they hang in the scene, never cut by the screen's edge. */
function put(
  element: HTMLElement,
  { light, x, y, em }: Place,
  width: number,
  height: number,
): void {
  if (light <= 0.002) {
    if (element.style.visibility !== "hidden") {
      element.style.visibility = "hidden";
    }
    return;
  }
  const { style, dataset } = element;
  // A phone on its side is low: letters stay large enough to read.
  const size = Math.max(14, (em * height) / 2);
  style.visibility = "visible";
  style.opacity = light.toFixed(3);
  style.fontSize = `${size.toFixed(2)}px`;
  // Reading the width is slow, and it only changes with the letters.
  const letters = `${width.toString()} ${element.textContent.length.toString()}`;
  if (dataset.letters !== letters || dataset.wide === undefined) {
    dataset.letters = letters;
    dataset.wide = (element.offsetWidth / size).toString();
  }
  const room = Math.max(0, (width - Number(dataset.wide) * size) / 2 - 14);
  const at = Math.min(room, Math.max(-room, (x * height) / 2));
  // The strip at the bottom keeps its place, also on a phone that lies on its side.
  const down = Math.min((-y * height) / 2, height / 2 - 76);
  style.transform = `translate(-50%, -50%) translate(${at.toFixed(2)}px, ${down.toFixed(2)}px)`;
}

function questionSize(text: string): string {
  return text.length > 240 ? "0.72em" : text.length > 130 ? "0.85em" : "1em";
}

/** Stars right behind a letter must not look like a part of it. */
const SHADE =
  "0 0 0.12em rgb(8 12 24 / 0.7), 0 0 0.45em rgb(8 12 24 / 0.65), 0 0 1em rgb(8 12 24 / 0.4)";

const BUTTON =
  "min-h-12 rounded-full px-6 text-lg tracking-wide outline-offset-4 transition-colors duration-200 focus-visible:outline-2";

/** How often the film comes back after the browser took its graphics away. */
const LIVES = 5;
/** Milliseconds to wait for the graphics before the film asks for new ones. */
const PATIENCE = 4000;

/** A thin line with a small knob, as high as a finger needs. */
const LINE = [
  "h-11 flex-1 cursor-pointer appearance-none rounded-full bg-transparent focus-visible:outline-2",
  "[&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,currentColor_var(--at),rgb(255_255_255/.28)_0)]",
  "[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-current",
  "[&::-moz-range-track]:h-0.5 [&::-moz-range-track]:bg-[linear-gradient(to_right,currentColor_var(--at),rgb(255_255_255/.28)_0)]",
  "[&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-current",
].join(" ");

export function Film({ semester, onNumbers, onClose }: FilmProps) {
  const frame = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const picture = useRef<Renderer | null>(null);
  const before = useRef<Player | null>(null);
  const [life, setLife] = useState(0);
  const places = useRef(new Map<string, HTMLElement>());
  const start = useRef<HTMLButtonElement>(null);
  const finale = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLInputElement>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isReady, setIsReady] = useState(false);
  const [isBroken, setIsBroken] = useState(false);
  const [hasStrip, setHasStrip] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const plan = useMemo(() => createPlan(semester), [semester]);
  const lines = useMemo(() => createLines(semester, plan), [semester, plan]);
  const { hardest } = semester;
  const asked: CSSProperties & Record<"--size", string> = {
    visibility: "hidden",
    fontWeight: 400,
    textShadow: SHADE,
    "--size": questionSize(hardest?.text ?? ""),
  };

  useEffect(() => {
    if (frame.current === null) {
      return;
    }
    // A canvas gives its lost context back, so every run gets a new canvas.
    const screen = document.createElement("canvas");
    screen.className = "absolute inset-0 size-full";
    frame.current.append(screen);
    const sky = createSky(semester, plan);
    let renderer: Renderer;
    try {
      renderer = new Renderer(screen, sky, plan, semester, (time, view) =>
        blocks(
          time,
          plan,
          view,
          lines,
          plan.quiet ? null : (semester.hardest?.text ?? null),
        ),
      );
    } catch {
      screen.remove();
      setIsBroken(true);
      return;
    }
    let shown = -1;
    const show = (now: Player) => {
      const { time, playing } = now;
      const { clientWidth: width, clientHeight: height } = screen;
      const view = renderer.view(now.moment());
      const count = counter(time, plan, sky);
      const counted_ = places.current.get("count");
      if (count !== shown && counted_ !== undefined) {
        shown = count;
        counted_.textContent = answersText(count);
      }
      for (const { id, place } of lines) {
        const element = places.current.get(id);
        if (element !== undefined) {
          put(element, place(time, view), width, height);
        }
      }
      const question = places.current.get("question");
      if (question !== undefined) {
        put(question, questionPlace(time, plan, view), width, height);
      }
      for (const [element, light] of [
        [start.current, 1 - smooth(plan.hold, plan.hold + 0.35, time)],
        [finale.current, smooth(plan.end - 2, plan.end - 0.8, time)],
      ] as const) {
        if (element !== null) {
          element.style.opacity = light.toFixed(3);
          element.style.visibility = light > 0 ? "visible" : "hidden";
        }
      }
      if (line.current !== null) {
        line.current.value = time.toFixed(2);
        line.current.style.setProperty(
          "--at",
          `${((100 * time) / plan.end).toFixed(2)}%`,
        );
      }
      setIsPlaying(playing);
    };
    const current = new Player(renderer, screen, plan, show);
    if (before.current !== null) {
      current.follow(before.current);
      before.current = null;
    }
    player.current = current;
    let isGone = false;
    let patience: number | undefined;
    const observer = new ResizeObserver(() => {
      current.resize();
      current.draw();
    });
    // Nothing of the old pictures is left: all of it is made again.
    const again = () => {
      window.clearTimeout(patience);
      if (!isGone) {
        setLife(life + 1);
      }
    };
    const onLost = (event: Event) => {
      // Without this the browser would never give them back.
      event.preventDefault();
      if (isGone) {
        return;
      }
      current.stop();
      observer.disconnect();
      picture.current = null;
      if (life >= LIVES) {
        setIsBroken(true);
        return;
      }
      before.current = current;
      patience = window.setTimeout(again, PATIENCE);
    };
    screen.addEventListener("webglcontextlost", onLost);
    screen.addEventListener("webglcontextrestored", again);
    const begin = async () => {
      await Promise.all([renderer.load(), document.fonts.ready]);
      if (isGone || before.current !== null) {
        return;
      }
      picture.current = renderer;
      current.resize();
      observer.observe(screen);
      current.run();
      setIsReady(true);
      window.__film = {
        ready: true,
        duration: plan.end,
        get time() {
          return current.time;
        },
        seek: (seconds) => {
          current.seek(seconds);
        },
        play: () => {
          current.play();
        },
        pause: () => {
          current.pause();
          setIsPlaying(false);
        },
      };
      // For the measuring script.
      Object.assign(window, {
        __measure: (seconds: number) => {
          current.seek(seconds);
          return renderer.measure(current.moment());
        },
      });
    };
    begin().catch(() => {
      if (!isGone && before.current === null) {
        setIsBroken(true);
      }
    });
    return () => {
      isGone = true;
      window.clearTimeout(patience);
      observer.disconnect();
      current.stop();
      renderer.dispose();
      screen.remove();
      delete window.__film;
    };
  }, [semester, plan, lines, life]);

  // The strip shows itself when someone reaches for it, and leaves while the film plays.
  const rest = useRef<number>(undefined);
  const reach = () => {
    setHasStrip(true);
    window.clearInterval(rest.current);
    rest.current = window.setInterval(() => {
      if (player.current?.playing !== false) {
        setHasStrip(false);
        window.clearInterval(rest.current);
      }
    }, 2600);
  };
  useEffect(
    () => () => {
      window.clearInterval(rest.current);
    },
    [],
  );

  const pointer = useRef<{ x: number; y: number; at: number } | null>(null);
  const letGo = (at: number) => {
    if (pointer.current !== null) {
      player.current?.release((at - pointer.current.at) / 1000);
      pointer.current = null;
    }
  };
  const keep = (id: string) => (element: HTMLElement | null) => {
    if (element === null) {
      places.current.delete(id);
    } else {
      places.current.set(id, element);
    }
  };

  const save = async () => {
    const { current } = player;
    if (current === null || picture.current === null || isSaving) {
      return;
    }
    setIsSaving(true);
    try {
      await sharePicture(
        picture.current,
        { ...current.moment(), time: plan.end },
        lines,
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isBroken) {
    return (
      <div className="absolute inset-0 grid place-content-center justify-items-center gap-6 bg-black p-8 text-center text-[#f3ede2]">
        <p className="text-xl">Ta przeglądarka nie pokaże tego filmu.</p>
        <button
          type="button"
          className={`${BUTTON} border border-current/45 hover:bg-white/12`}
          onClick={onNumbers}
        >
          Wszystkie liczby
        </button>
      </div>
    );
  }

  return (
    <div
      className={`${titles.className} absolute inset-0 touch-none overflow-hidden bg-black text-[#f3ede2] select-none`}
      style={{ fontWeight: 300 }}
      onPointerMove={(event) => {
        reach();
        const from = pointer.current;
        const { clientX: x, clientY: y, timeStamp: at } = event;
        if (from !== null) {
          const by = 1.6 / event.currentTarget.clientHeight;
          player.current?.drag(
            (x - from.x) * -by,
            (y - from.y) * -by,
            (at - from.at) / 1000,
          );
          pointer.current = { x, y, at };
        }
      }}
      onPointerDown={(event) => {
        reach();
        if (event.target instanceof HTMLCanvasElement) {
          event.currentTarget.setPointerCapture(event.pointerId);
          pointer.current = {
            x: event.clientX,
            y: event.clientY,
            at: event.timeStamp,
          };
        }
      }}
      onPointerUp={(event) => {
        letGo(event.timeStamp);
      }}
      onPointerCancel={(event) => {
        letGo(event.timeStamp);
      }}
    >
      <div
        ref={frame}
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
      />
      <div className="pointer-events-none absolute inset-0">
        {lines.map(({ id, text, color, weight, wraps }) => (
          <p
            key={id}
            ref={keep(id)}
            className={`absolute top-1/2 left-1/2 ${wraps === true ? "line-clamp-4 w-max max-w-[88vw] text-center leading-tight text-balance wrap-anywhere" : "whitespace-nowrap"}`}
            style={{
              visibility: "hidden",
              color,
              fontWeight: weight,
              textShadow: SHADE,
            }}
          >
            {text}
          </p>
        ))}
        {hardest === null || plan.quiet ? null : (
          <div
            ref={keep("question")}
            className="absolute top-1/2 left-1/2 w-max max-w-[15em] text-center text-[#f6f3ff] landscape:max-w-[19em]"
            style={asked}
          >
            {hardest.image === null ? (
              <MarkdownRenderer className="line-clamp-6 text-[length:var(--size)] leading-snug text-balance wrap-anywhere text-inherit [&_*]:text-inherit [&_p]:my-0">
                {hardest.text}
              </MarkdownRenderer>
            ) : (
              <p className="line-clamp-6 leading-snug wrap-anywhere">
                {`Pytanie z\u00A0obrazkiem z\u00A0quizu „${hardest.quiz}”`}
              </p>
            )}
          </div>
        )}
      </div>
      <button
        ref={start}
        type="button"
        className={`${BUTTON} absolute top-[25%] left-1/2 -translate-x-1/2 border border-current/45 px-9 text-xl hover:bg-white/12 landscape:top-[38%] landscape:left-[calc(50%-15vh)]`}
        style={{ visibility: isReady ? undefined : "hidden" }}
        onClick={() => {
          player.current?.play();
        }}
      >
        Start
      </button>
      <div
        ref={finale}
        className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 bg-linear-to-t from-black/75 from-35% to-transparent px-4 pt-20 pb-[max(4.75rem,7%)]"
        style={{ visibility: "hidden" }}
      >
        <button
          type="button"
          className={`${BUTTON} bg-[#f6ead6] px-9 font-normal text-[#1a120a] hover:bg-white disabled:opacity-70 max-sm:basis-64`}
          disabled={isSaving}
          onClick={() => {
            void save();
          }}
        >
          Udostępnij
        </button>
        <button
          type="button"
          className={`${BUTTON} hover:bg-white/12`}
          onClick={() => {
            player.current?.play(plan.hold);
          }}
        >
          Jeszcze raz
        </button>
        <button
          type="button"
          className={`${BUTTON} hover:bg-white/12`}
          onClick={onNumbers}
        >
          Wszystkie liczby
        </button>
      </div>
      <div
        className={`absolute inset-x-0 bottom-0 flex items-center gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-opacity duration-500 ${hasStrip ? "" : "pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100"}`}
      >
        <button
          type="button"
          aria-label={isPlaying ? "Zatrzymaj" : "Odtwórz"}
          className="grid size-11 place-items-center rounded-full outline-offset-2 focus-visible:outline-2"
          onClick={() => {
            const { current } = player;
            if (current === null) {
              return;
            }
            if (current.playing && current.time < plan.end) {
              current.pause();
            } else {
              current.play();
            }
            setIsPlaying(current.playing);
          }}
        >
          {isPlaying ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <input
          ref={line}
          type="range"
          aria-label="Czas filmu"
          min={0}
          max={plan.end}
          step={0.05}
          defaultValue={0}
          className={LINE}
          onInput={(event) => {
            player.current?.scrub(Number(event.currentTarget.value));
          }}
        />
        <button
          type="button"
          aria-label="Zamknij"
          className="grid size-11 place-items-center rounded-full outline-offset-2 focus-visible:outline-2"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
    </div>
  );
}
