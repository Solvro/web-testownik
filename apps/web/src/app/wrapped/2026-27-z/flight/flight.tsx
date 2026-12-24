"use client";

import { PauseIcon, PlayIcon, Share2Icon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { CaptionText } from "../components/caption";
import { ChartCanvas } from "../components/chart-canvas";
import { HardestQuestion, QuizList } from "../components/details";
import { HideNames } from "../components/hide-names";
import { Opening, OpeningLight } from "../components/opening";
import { TEXT_AREA } from "../components/text-area";
import { digits } from "../fonts";
import { ShareDialog } from "../share/share-dialog";
import { usePoster } from "../share/use-poster";
import { createCaption, describeChart } from "../story/captions";
import { formatNumber } from "../story/plural";
import type { Semester } from "../story/semester";
import { Engine } from "./engine";
import type { FlightState } from "./engine";
import type { Moment } from "./journey";
import { project } from "./matrix";
import type { Camera, Vector } from "./matrix";
import { CLUSTER_STEP, FADE_DELAY, HOUR_LABEL_RADIUS } from "./stops";

const HOURS = [0, 6, 12, 18];
/** A finger moves a little even when it only taps. */
const TAP_PIXELS = 10;
const SWIPE_PIXELS = 44;
const WHEEL_PIXELS = 60;
const WHEEL_PAUSE_MS = 700;

function hourPlace(hour: number): Vector {
  const angle = (hour / 24) * 2 * Math.PI;
  return [
    Math.sin(angle) * HOUR_LABEL_RADIUS,
    0,
    -Math.cos(angle) * HOUR_LABEL_RADIUS,
  ];
}

/** Opacity that follows the clock of a stop, in seconds. */
function appearing(stop: "quizzes" | "rank", from: number, seconds: number) {
  return `clamp(0, (var(--${stop}, 9) - ${from.toString()}) / ${seconds.toString()}, 1)`;
}

/** Nothing behind a full-screen film should scroll or take the focus. */
function usePageBehind(): void {
  useEffect(() => {
    const root = document.documentElement;
    const { body } = document;
    const previous = {
      overflow: root.style.overflow,
      root: root.style.backgroundColor,
      body: body.style.background,
    };
    root.style.overflow = "hidden";
    // Safari tints its toolbars with the colour of the page.
    root.style.backgroundColor = "#04060e";
    body.style.background = "#04060e";
    const behind = [...body.children].filter(
      (element) =>
        element instanceof HTMLElement &&
        !element.inert &&
        element.dataset.wrappedFilm === undefined,
    ) as HTMLElement[];
    for (const element of behind) {
      element.inert = true;
    }
    return () => {
      root.style.overflow = previous.overflow;
      root.style.backgroundColor = previous.root;
      body.style.background = previous.body;
      for (const element of behind) {
        element.inert = false;
      }
    };
  }, []);
}

interface FlightProps {
  semester: Semester;
  initialStop: number;
  hideNames: boolean;
  onHideNames: (hidden: boolean) => void;
  /** Keeps the place for the page without motion. */
  onStop: (index: number) => void;
  onPage: () => void;
  onClose: () => void;
  /** WebGL is missing or was taken away during the film. */
  onFail: (reason: "missing" | "lost") => void;
}

export function Flight({
  semester,
  initialStop,
  hideNames,
  onHideNames,
  onStop,
  onPage,
  onClose,
  onFail,
}: FlightProps) {
  const [state, setState] = useState<FlightState | null>(null);
  const [sharing, setSharing] = useState(false);
  const engineRef = useRef<Engine | null>(null);
  const filmRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const figureRef = useRef<HTMLSpanElement>(null);
  const hoursRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const pauseRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const wheel = useRef({ sum: 0, until: 0 });
  usePageBehind();

  const { stops } = semester;
  const last = stops.length - 1;
  const index = state?.index ?? initialStop;
  const captionStop = stops[state?.caption ?? initialStop];
  const caption = createCaption(captionStop, semester);
  const onPaper = state?.paper === true;
  const isStart = captionStop === "start";
  // Before that nobody would hear a tap on "Lecimy".
  const isReady = state !== null;
  // Drawing them takes a while, so never during a flight.
  const poster = usePoster(
    semester,
    index >= stops.indexOf("rank") && state?.resting === true,
  );

  const countUp = (moment: Moment) => {
    const element = figureRef.current;
    if (element === null || captionStop !== "time" || semester.minutes === 0) {
      return;
    }
    const { minutes } = semester;
    const total = minutes < 60 ? minutes : Math.floor(minutes / 60);
    const progress = moment.count;
    element.textContent = formatNumber(
      Math.round(total * progress * progress * (3 - 2 * progress)),
    );
  };

  const placeHours = (moment: Moment, camera: Camera) => {
    const layer = hoursRef.current;
    const stage = stageRef.current;
    if (layer === null || stage === null) {
      return;
    }
    const opacity =
      semester.peakHour === null ? 0 : Math.max(0, moment.view.clock * 3 - 2);
    layer.style.opacity = opacity.toString();
    if (opacity > 0) {
      for (const [order, label] of [...layer.children].entries()) {
        const { x, y } = project(camera, hourPlace(HOURS[order]));
        (label as HTMLElement).style.transform =
          `translate(${(x * stage.clientWidth).toFixed(1)}px, ${(y * stage.clientHeight).toFixed(1)}px) translate(-50%, -50%)`;
      }
    }
  };

  /** Some words appear together with the light they describe. */
  const placeInTime = ({ stop, reading }: Moment) => {
    if (stop === "quizzes" || stop === "rank") {
      filmRef.current?.style.setProperty(
        `--${stop}`,
        Math.min(9, reading).toFixed(2),
      );
    }
  };

  const onFrame = useEffectEvent((moment: Moment, camera: Camera) => {
    countUp(moment);
    placeInTime(moment);
    placeHours(moment, camera);
  });
  const onState = useEffectEvent((next: FlightState) => {
    if (next.index !== index) {
      onStop(next.index);
    }
    setState(next);
  });
  const onEnd = useEffectEvent(onFail);

  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) {
      return;
    }
    const engine = Engine.create(stage, semester, initialStop, {
      onState: (next) => {
        onState(next);
      },
      onFrame: (moment, camera) => {
        onFrame(moment, camera);
      },
      onFail: (reason) => {
        onEnd(reason);
      },
    });
    if (engine === null) {
      onEnd("missing");
      return;
    }
    engineRef.current = engine;
    return () => {
      engineRef.current = null;
      engine.dispose();
    };
    // `initialStop` only says where to begin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semester]);

  // Stars step back behind the text, wherever it ends up.
  useEffect(() => {
    const element = captionRef.current;
    const stage = stageRef.current;
    if (element === null || stage === null) {
      return;
    }
    const observer = new ResizeObserver(() => {
      engineRef.current?.setQuiet(element.getBoundingClientRect());
    });
    observer.observe(element);
    // A new window size can move the text without changing its size.
    observer.observe(stage);
    return () => {
      observer.disconnect();
    };
  }, [captionStop]);

  // Focus moves by itself during the film; only a keyboard needs to see where.
  useEffect(() => {
    const film = filmRef.current;
    if (film === null) {
      return;
    }
    const onPointer = () => {
      film.dataset.input = "pointer";
    };
    const onKey = () => {
      delete film.dataset.input;
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // The controls change with the film. Whoever loses theirs gets the next one.
  useEffect(() => {
    const active = document.activeElement;
    if (
      active === null ||
      active === document.body ||
      active.closest("[inert]") !== null
    ) {
      const next = onPaper ? headingRef : isStart ? startRef : pauseRef;
      next.current?.focus({ preventScroll: true });
    }
  }, [index, isStart, onPaper, isReady]);

  const go = (target: number) => {
    engineRef.current?.go(Math.min(last, Math.max(0, target)));
  };
  const announce = () => {
    const { title, figure, unit, text } = createCaption(stops[index], semester);
    return [`${title}.`, figure, unit === undefined ? "" : `${unit}.`, text]
      .filter(Boolean)
      .join(" ");
  };
  const play = () => {
    engineRef.current?.play();
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { target } = event;
    if (
      sharing ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }
    const isControl =
      target instanceof HTMLElement &&
      target.closest("button, a, input, [role=switch]") !== null;
    switch (event.key) {
      case "Escape": {
        onClose();
        return;
      }
      case " ":
      case "p":
      case "P": {
        if (isControl && event.key === " ") {
          return;
        }
        engineRef.current?.toggle();
        break;
      }
      case "ArrowRight":
      case "PageDown": {
        if (target instanceof HTMLInputElement) {
          return;
        }
        go(index + 1);
        break;
      }
      case "ArrowLeft":
      case "PageUp": {
        if (target instanceof HTMLInputElement) {
          return;
        }
        go(index - 1);
        break;
      }
      case "Home": {
        go(0);
        break;
      }
      case "End": {
        go(last);
        break;
      }
      default: {
        return;
      }
    }
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      onKeyDown(event);
    };
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
    };
  }, []);

  const onPointerUp = (event: React.PointerEvent) => {
    const start = press.current;
    press.current = null;
    if (start === null || onPaper) {
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) < TAP_PIXELS) {
      if (event.timeStamp - start.at > 500) {
        return;
      }
      if (index === 0) {
        play();
      } else {
        go(index + (event.clientX < window.innerWidth / 3 ? -1 : 1));
      }
    } else if (
      Math.abs(dy) > SWIPE_PIXELS &&
      Math.abs(dy) > Math.abs(dx) * 1.5
    ) {
      go(index + (dy < 0 ? 1 : -1));
    }
  };

  const onWheel = (event: React.WheelEvent) => {
    // With Ctrl it is a zoom gesture.
    if (event.ctrlKey || onPaper) {
      return;
    }
    const now = event.timeStamp;
    if (now < wheel.current.until) {
      return;
    }
    wheel.current.sum += event.deltaY;
    if (Math.abs(wheel.current.sum) >= WHEEL_PIXELS) {
      const direction = Math.sign(wheel.current.sum);
      wheel.current = { sum: 0, until: now + WHEEL_PAUSE_MS };
      go(index + direction);
    }
  };

  const disc = state?.disc;
  const isPlaying = state?.playing === true;

  return createPortal(
    <div
      data-wrapped-film
      ref={filmRef}
      role="dialog"
      aria-modal="true"
      aria-label="Testownik Wrapped, przelot przez semestr"
      className={cn(
        digits.variable,
        "winter fixed inset-0 z-50 overflow-hidden bg-(--night) text-(--starlight) select-none",
      )}
    >
      <div
        ref={stageRef}
        aria-hidden
        className="absolute inset-0 touch-pan-x touch-pinch-zoom"
        onPointerDown={(event) => {
          press.current = event.isPrimary
            ? { x: event.clientX, y: event.clientY, at: event.timeStamp }
            : null;
        }}
        onPointerCancel={() => {
          press.current = null;
        }}
        onPointerUp={onPointerUp}
        onWheel={onWheel}
      />
      <div
        className={cn(
          "pointer-events-none absolute inset-0 transition-opacity duration-300",
          index > 0 && "invisible opacity-0 transition-all",
        )}
      >
        <OpeningLight />
      </div>
      <div
        ref={hoursRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 text-lg font-semibold opacity-0"
      >
        {HOURS.map((hour) => (
          <span key={hour} className="absolute top-0 left-0">
            {hour}
          </span>
        ))}
      </div>
      <div
        aria-hidden
        className="winter-scrim pointer-events-none absolute inset-x-0 bottom-0 h-[56%] landscape:inset-y-0 landscape:right-auto landscape:h-auto landscape:w-[62%]"
      />

      <div
        className={cn(
          TEXT_AREA,
          "transition-opacity duration-300",
          state?.captionVisible === false && "opacity-0",
          onPaper && "invisible",
        )}
      >
        <div
          ref={captionRef}
          key={captionStop}
          style={
            captionStop === "rank"
              ? { opacity: appearing("rank", FADE_DELAY, 0.3) }
              : undefined
          }
          className="max-h-full overflow-y-auto [--figure-size:min(9.5rem,20dvh)] [@media(max-height:500px)]:pointer-events-auto"
        >
          {isStart ? (
            <Opening
              semester={semester}
              startRef={startRef}
              onStart={isReady ? play : undefined}
              onPage={onPage}
            />
          ) : (
            <CaptionText
              caption={caption}
              figureRef={figureRef}
              noteClassName="text-(--mist)"
            />
          )}
          {captionStop === "quizzes" ? (
            <QuizList
              quizzes={semester.quizzes}
              hideNames={hideNames}
              className="mt-3 max-w-[34rem] gap-1.5 [@media(max-height:700px)]:[&_.line-clamp-2]:line-clamp-1"
              itemStyle={(order) => ({
                opacity: appearing("quizzes", order * CLUSTER_STEP, 0.25),
              })}
            />
          ) : null}
          {captionStop === "hardest" && semester.hardest !== null ? (
            <HardestQuestion
              hardest={semester.hardest}
              hideNames={hideNames}
              className="mt-3 max-w-[34rem] [&_blockquote]:line-clamp-4"
            />
          ) : null}
          {captionStop === "quizzes" || captionStop === "hardest" ? (
            <div className="pointer-events-auto w-fit text-(--mist)">
              <HideNames checked={hideNames} onChange={onHideNames} />
            </div>
          ) : null}
        </div>
      </div>

      <div
        inert={!onPaper}
        className={cn(
          "absolute inset-0 bg-(--paper) text-(--ink) transition-opacity duration-1000",
          !onPaper && "pointer-events-none opacity-0 duration-300",
        )}
      >
        {disc === undefined || index !== last ? null : (
          <ChartCanvas
            semester={semester}
            place={() => disc}
            label={describeChart(semester)}
            className="absolute inset-0 size-full"
          />
        )}
        <div className="absolute inset-x-0 bottom-0 flex max-h-full flex-col gap-5 overflow-y-auto px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] landscape:inset-y-0 landscape:right-auto landscape:w-[42%] landscape:justify-center landscape:pt-14 landscape:pl-[max(2rem,5vw)] [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:landscape:w-1/2">
          <div>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-3xl leading-tight font-bold text-balance outline-none lg:text-5xl [@media(max-height:500px)]:text-2xl"
            >
              Tak wygląda Twój semestr z góry.
            </h2>
            <p className="mt-2 text-lg text-(--ink-soft) lg:text-[1.3125rem]">
              {semester.label}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              className="bg-(--ink) px-5 text-base text-white hover:bg-(--ink)/90"
              onClick={() => {
                setSharing(true);
              }}
            >
              <Share2Icon />
              Udostępnij
            </Button>
            <Button
              size="lg"
              variant="ghost"
              className="text-base text-(--ink) hover:bg-(--ink)/10 hover:text-(--ink) dark:hover:bg-(--ink)/10"
              onClick={onPage}
            >
              Wszystkie liczby
            </Button>
            <Button
              size="lg"
              variant="ghost"
              className="text-base text-(--ink) hover:bg-(--ink)/10 hover:text-(--ink) dark:hover:bg-(--ink)/10"
              onClick={() => {
                engineRef.current?.replay();
              }}
            >
              Jeszcze raz
            </Button>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "absolute inset-x-0 top-0 flex items-center gap-3 px-3 pt-[calc(0.25rem+env(safe-area-inset-top))] landscape:px-6 landscape:pt-3",
          onPaper && "text-(--ink)",
        )}
      >
        <div
          className="@container relative h-11 min-w-0 flex-1 rounded-md outline-offset-2 has-focus-visible:outline-2 has-focus-visible:outline-current"
          style={{ "--segments": stops.length } as React.CSSProperties}
        >
          <div aria-hidden className="absolute inset-0 flex items-center gap-1">
            {stops.map((stop, order) => (
              <span
                key={stop}
                className={cn(
                  "h-1 flex-1 rounded-full bg-current transition-opacity duration-300",
                  order <= index ? "opacity-95" : "opacity-30",
                )}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={last}
            step={1}
            value={index}
            aria-label="Miejsce w historii"
            aria-valuetext={`${createCaption(stops[index], semester).title}, ${(index + 1).toString()} z ${stops.length.toString()}`}
            className="winter-progress absolute inset-0 size-full"
            onChange={(event) => {
              go(event.target.valueAsNumber);
            }}
          />
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Zamknij"
          className="size-11 text-current hover:bg-current/10 hover:text-current dark:hover:bg-current/10"
          onClick={onClose}
        >
          <XIcon className="size-6" />
        </Button>
      </div>

      {isStart || onPaper ? null : (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] landscape:right-auto landscape:justify-start landscape:gap-2 landscape:pl-[max(1.25rem,calc(5vw-0.75rem))]">
          <Button
            size="lg"
            variant="ghost"
            ref={pauseRef}
            className="text-base text-(--starlight) hover:bg-white/10 hover:text-(--starlight) dark:hover:bg-white/10"
            onClick={() => {
              engineRef.current?.toggle();
            }}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
            {isPlaying ? "Pauza" : "Leć dalej"}
          </Button>
          {index === last ? null : (
            <Button
              size="lg"
              variant="ghost"
              className="text-base text-(--starlight) hover:bg-white/10 hover:text-(--starlight) dark:hover:bg-white/10"
              onClick={() => {
                go(last);
              }}
            >
              Pomiń
            </Button>
          )}
        </div>
      )}

      <p aria-live="polite" className="sr-only">
        {index === 0 ? "" : announce()}
      </p>
      <ShareDialog
        semester={semester}
        state={poster}
        open={sharing}
        onOpenChange={setSharing}
      />
    </div>,
    document.body,
  );
}
