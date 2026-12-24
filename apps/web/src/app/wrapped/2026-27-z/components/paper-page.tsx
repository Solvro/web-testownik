"use client";

import { PlayIcon, Share2Icon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { SUMMER_2026 } from "../../editions";
import { ShareDialog } from "../share/share-dialog";
import { usePoster } from "../share/use-poster";
import { createCaption } from "../story/captions";
import type { Semester, StopId } from "../story/semester";
import { CaptionText } from "./caption";
import { ChartCanvas } from "./chart-canvas";
import { HardestQuestion, QuizList } from "./details";
import { HideNames } from "./hide-names";

const placeChart = (width: number, height: number) => ({
  x: width / 2,
  y: height / 2,
  radius: Math.min(width, height) / 2 / 1.24,
});

/** Every fact of the film as an ordinary page: no motion, no WebGL. */
export function PaperPage({
  semester,
  focusStop,
  notice,
  hideNames,
  onHideNames,
  onWatch,
}: {
  semester: Semester;
  /** The stop at which the film was left, to go on from there. */
  focusStop: StopId | null;
  notice?: string;
  hideNames: boolean;
  onHideNames: (hidden: boolean) => void;
  /** Null when this browser cannot play the film. */
  onWatch: (() => void) | null;
}) {
  const [sharing, setSharing] = useState(false);
  const poster = usePoster(semester, true);
  const focusRef = useRef<HTMLElement>(null);

  useEffect(() => {
    focusRef.current?.focus({ preventScroll: true });
    focusRef.current?.scrollIntoView({ block: "center" });
  }, [focusStop]);

  const stops = semester.stops.filter(
    (stop) => stop !== "start" && stop !== "finale",
  );

  return (
    <article className="winter -mx-4 bg-(--paper) px-5 py-10 text-(--ink) sm:mx-0 sm:rounded-2xl sm:px-10 lg:px-14 lg:py-14">
      <header className="grid gap-6">
        <div>
          <h1 className="text-4xl leading-none font-extrabold tracking-tight text-balance sm:text-6xl">
            Twój semestr w Testowniku
          </h1>
          <p className="mt-3 text-lg text-pretty text-(--ink-soft)">
            {semester.label}, {semester.dateRange}
          </p>
        </div>
        {notice === undefined ? null : (
          <p role="status" className="max-w-[60ch] text-lg">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="lg"
            className="bg-(--ink) text-base text-white hover:bg-(--ink)/90"
            onClick={() => {
              setSharing(true);
            }}
          >
            <Share2Icon />
            Udostępnij
          </Button>
          {onWatch === null ? null : (
            <Button
              size="lg"
              variant="ghost"
              className="text-base text-(--ink) hover:bg-(--ink)/10 hover:text-(--ink) dark:hover:bg-(--ink)/10"
              onClick={onWatch}
            >
              <PlayIcon />
              Obejrzyj przelot
            </Button>
          )}
        </div>
      </header>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <ChartCanvas
            semester={semester}
            place={placeChart}
            label="Mapa semestru: każda kropka to odpowiedź. Kąt oznacza godzinę, a odległość od środka dzień semestru. Te same dane są opisane na tej stronie."
            className="aspect-square w-full max-w-2xl"
          />
          <p className="mt-2 text-base text-(--ink-soft)">
            Kropki to dobre odpowiedzi, czerwone kółka błędne.
            {semester.grid === null
              ? " Układ jest tylko ilustracją."
              : " Godziny idą jak na zegarze, a semestr od środka do brzegu."}
          </p>
        </div>

        <div className="grid content-start gap-12">
          {stops.map((stop) => {
            const caption = createCaption(stop, semester);
            return (
              <section
                key={stop}
                ref={stop === focusStop ? focusRef : undefined}
                tabIndex={-1}
                aria-labelledby={`wrapped-${stop}`}
                className="scroll-mt-6 rounded-sm outline-offset-8 focus-visible:outline-2 focus-visible:outline-(--ink)"
              >
                <h2
                  id={`wrapped-${stop}`}
                  className="mb-3 text-lg font-semibold text-(--ink-soft)"
                >
                  {caption.title}
                </h2>
                <CaptionText
                  caption={caption}
                  noteClassName="text-(--ink-soft)"
                />
                {stop === "quizzes" ? (
                  <>
                    <QuizList
                      quizzes={semester.quizzes}
                      hideNames={hideNames}
                      className="mt-4"
                    />
                    <div className="mt-2">
                      <HideNames checked={hideNames} onChange={onHideNames} />
                    </div>
                  </>
                ) : null}
                {stop === "hardest" && semester.hardest !== null ? (
                  <HardestQuestion
                    hardest={semester.hardest}
                    hideNames={hideNames}
                    className="mt-4"
                  >
                    {semester.hardest.image === null ? null : (
                      // Uploaded by users, any host and any size.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={semester.hardest.image}
                        alt="Ilustracja do pytania"
                        className="mt-3 max-h-80 max-w-full rounded-md"
                      />
                    )}
                  </HardestQuestion>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>

      <footer className="mt-14 text-base">
        <Link href={SUMMER_2026.path} className="underline underline-offset-4">
          Zobacz poprzedni Wrapped
        </Link>
      </footer>
      <ShareDialog
        semester={semester}
        state={poster}
        open={sharing}
        onOpenChange={setSharing}
      />
    </article>
  );
}
