"use client";

import { PlayIcon, Share2Icon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { SUMMER_2026 } from "../../editions";
import {
  SEASON,
  formatAnswers,
  formatDays,
  formatHour,
  formatHours,
  formatTimes,
} from "../story/captions";
import { counted, formatNumber, plural } from "../story/plural";
import type { ActivityGrid, Semester } from "../story/semester";
import { hourTotal, weekDays, weekTotal } from "../story/semester";
import type { Column } from "./column-chart";
import { ColumnChart } from "./column-chart";
import { HardestQuestion, QuizList } from "./details";
import { HideNames } from "./hide-names";
import { Landscape } from "./landscape";
import { Prints } from "./prints";

const monthName = new Intl.DateTimeFormat("pl-PL", {
  month: "long",
  timeZone: "UTC",
});

async function share(text: string): Promise<void> {
  // Older browsers have no share sheet, whatever the types say.
  const { share: open } = navigator as Partial<Navigator>;
  if (open !== undefined) {
    try {
      await open.call(navigator, { text });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Skopiowano do schowka.");
  } catch {
    toast.error("Nie udało się skopiować.");
  }
}

function focusHeading(heading: HTMLHeadingElement | null): void {
  if (heading !== null) {
    window.scrollTo({ top: 0 });
    heading.focus({ preventScroll: true });
  }
}

/** Large numbers with their units, as in the film. */
function Figure({ parts }: { parts: [figure: string, unit: string][] }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      {parts.map(([figure, unit]) => (
        <span key={unit} className="flex flex-wrap items-baseline gap-x-2.5">
          {/* The spaces are for screen readers: the gaps are all one sees. */}
          <span className="text-[clamp(3rem,16vw,4.5rem)] leading-none font-semibold tracking-tight whitespace-nowrap">
            {figure}
          </span>{" "}
          <span className="text-xl leading-tight font-medium sm:text-2xl">
            {unit}{" "}
          </span>
        </span>
      ))}
    </p>
  );
}

function Below({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-lg text-(--ink-soft)">{children}</p>;
}

function Section({
  title,
  lead,
  className,
  children,
}: {
  title: string;
  /** The one fact to take from the section. */
  lead?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn("border-t border-(--hairline) pt-6", className)}
    >
      <h2 id={id} className="text-2xl leading-tight font-semibold">
        {title}
      </h2>
      {lead === undefined ? null : (
        <p className="mt-1 text-lg text-(--ink-soft)">{lead}</p>
      )}
      <div className="mt-6">{children}</div>
    </section>
  );
}

function HoursChart({ hours, grid, peakHour }: Semester) {
  if (peakHour === null) {
    return null;
  }
  const sum = hours.reduce((result, weight) => result + weight, 0);
  return (
    <Section title="Godziny" lead={`Najczęściej o ${peakHour.toString()}:00`}>
      <ColumnChart
        caption="Odpowiedzi według godziny"
        nameLabel="Godzina"
        valueLabel="Odpowiedzi"
        marked={peakHour}
        columns={hours.map((weight, hour) => ({
          name: formatHour(hour),
          // Without the grid only the proportions are known.
          value:
            grid === null
              ? `${Math.round((weight / sum) * 100).toString()}% odpowiedzi`
              : formatAnswers(hourTotal(grid, hour)),
          size: weight,
          tick: hour % 6 === 0 ? hour.toString() : undefined,
        }))}
      />
    </Section>
  );
}

/** The month that begins in this week; the term begins with one too. */
function monthTick(
  grid: ActivityGrid,
  week: number,
): Pick<Column, "tick" | "isMinorTick"> {
  const { from, to } = weekDays(grid, week);
  const isNew = from.getUTCMonth() !== to.getUTCMonth();
  if (week > 0 && from.getUTCDate() !== 1 && !isNew) {
    return {};
  }
  const month = week === 0 ? from : to;
  return {
    tick: monthName.format(month),
    isMinorTick: (month.getUTCMonth() - grid.start.getUTCMonth()) % 2 !== 0,
  };
}

function WeeksChart({ grid, busiestWeek }: Semester) {
  if (grid === null || busiestWeek === null) {
    return null;
  }
  return (
    <Section
      title="Tygodnie"
      lead={`Rekordowy tydzień: ${formatDays(busiestWeek.from, busiestWeek.to)}`}
    >
      <ColumnChart
        caption="Odpowiedzi według tygodnia"
        nameLabel="Tydzień"
        valueLabel="Odpowiedzi"
        marked={busiestWeek.index}
        columns={Array.from({ length: grid.weeks }, (_, week) => {
          const { from, to } = weekDays(grid, week);
          const total = weekTotal(grid, week);
          return {
            name: formatDays(from, to),
            value: formatAnswers(total),
            size: total,
            ...monthTick(grid, week),
          };
        })}
      />
    </Section>
  );
}

/** Every number of the semester as an ordinary page: no motion, no WebGL. */
export function NumbersPage({
  semester,
  shareText,
  notice,
  focusOnOpen,
  hideNames,
  onHideNames,
  onWatch,
}: {
  semester: Semester;
  shareText: string;
  /** Why the film gave way to this page. */
  notice?: string;
  /** For people who come from the film: the button they pressed is gone. */
  focusOnOpen: boolean;
  hideNames: boolean;
  onHideNames: (hidden: boolean) => void;
  /** Null when this browser cannot play the film. */
  onWatch: (() => void) | null;
}) {
  const {
    minutes,
    activeDays,
    answers,
    sessions,
    accuracyPercent,
    firstAttemptPercent,
    correct,
    wrong,
    quizzes,
    hardest,
    creator,
    rankBand,
  } = semester;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const time: [string, string][] = [];
  // "47 godzin 12 minut nauki"
  if (hours > 0) {
    const unit = plural(hours, "godzina", "godziny", "godzin");
    time.push([formatNumber(hours), rest > 0 ? unit : `${unit} nauki`]);
  }
  if (rest > 0) {
    const unit = plural(rest, "minuta", "minuty", "minut");
    time.push([rest.toString(), `${unit} nauki`]);
  }
  const button = "px-4 text-base";
  const mainButton = "bg-(--ink) text-(--snow) hover:bg-(--ink)/90";

  return (
    <article className="winter relative -mx-4 overflow-hidden bg-linear-to-b from-(--snow) to-(--snow-shade) text-(--ink) sm:mx-0 sm:rounded-2xl">
      <Landscape className="h-64 sm:h-80 lg:h-108" />
      <div className="relative -mt-8 px-5 pb-10 sm:px-10 lg:px-14 lg:pb-14">
        <header>
          <h1
            ref={focusOnOpen ? focusHeading : undefined}
            tabIndex={-1}
            className="text-4xl leading-tight font-semibold text-balance outline-none sm:text-5xl"
          >
            {SEASON}
          </h1>
          <p className="mt-2 text-lg text-(--ink-soft)">{semester.dateRange}</p>
          {notice === undefined ? null : (
            <p role="status" className="mt-5 text-lg font-medium">
              {notice}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            {onWatch === null ? null : (
              <Button
                size="lg"
                className={cn(button, mainButton)}
                onClick={onWatch}
              >
                <PlayIcon />
                Obejrzyj film
              </Button>
            )}
            <Button
              size="lg"
              variant={onWatch === null ? "default" : "ghost"}
              className={cn(
                button,
                onWatch === null
                  ? mainButton
                  : "text-(--ink) hover:bg-(--ink)/10 hover:text-(--ink) dark:hover:bg-(--ink)/10",
              )}
              onClick={() => {
                void share(shareText);
              }}
            >
              <Share2Icon />
              Udostępnij
            </Button>
          </div>
        </header>

        <div className="mt-14 grid grid-cols-[minmax(0,1fr)] gap-14 lg:mt-16 lg:grid-cols-2 lg:gap-y-16">
          <section
            aria-label="Nauka"
            className="grid gap-10 lg:col-span-2 lg:grid-cols-2 lg:gap-14"
          >
            {time.length > 0 || activeDays !== null ? (
              <div>
                {time.length > 0 ? <Figure parts={time} /> : null}
                {activeDays === null ? null : (
                  <Below>
                    {`${counted(activeDays, "dzień", "dni", "dni")} z\u00A0nauką`}
                  </Below>
                )}
              </div>
            ) : null}
            <div>
              <Figure
                parts={[
                  [
                    formatNumber(answers),
                    plural(answers, "odpowiedź", "odpowiedzi", "odpowiedzi"),
                  ],
                ]}
              />
              <Below>
                {counted(sessions, "sesja", "sesje", "sesji")}
                {sessions > 1
                  ? `, średnio ${formatAnswers(Math.round(answers / sessions))} na sesję`
                  : ""}
              </Below>
            </div>
          </section>

          <Section title="Dobre i złe odpowiedzi" className="lg:col-span-2">
            {accuracyPercent === null ? null : (
              <div className="mb-8 grid gap-6 sm:grid-cols-2 lg:gap-14">
                <Figure
                  parts={[[`${accuracyPercent.toString()}%`, "dobrze"]]}
                />
                <Figure
                  parts={[
                    [
                      `${firstAttemptPercent.toString()}%`,
                      "dobrze za pierwszym razem",
                    ],
                  ]}
                />
              </div>
            )}
            <Prints right={correct} wrong={wrong} />
          </Section>

          <HoursChart {...semester} />
          <WeeksChart {...semester} />

          {quizzes.length > 0 ? (
            <Section title="Najwięcej czasu">
              <QuizList quizzes={quizzes} hideNames={hideNames} />
              <div className="mt-6">
                <HideNames checked={hideNames} onChange={onHideNames} />
              </div>
            </Section>
          ) : null}

          {hardest === null ? null : (
            <Section title="Najtrudniejsze pytanie">
              <HardestQuestion
                hardest={hardest}
                hideNames={hideNames}
                className="text-xl"
              />
              <p className="mt-6 flex flex-wrap gap-x-6 text-2xl font-semibold">
                <span className="text-(--wrong-text)">
                  {formatTimes(hardest.wrong)}&nbsp;źle
                </span>{" "}
                <span className="text-(--right-text)">
                  {formatTimes(hardest.correct)}&nbsp;dobrze
                </span>
              </p>
            </Section>
          )}

          {creator === null ? null : (
            <Section
              title="Twoje quizy"
              lead={`${plural(creator.people, "Uczyła się", "Uczyły się", "Uczyło się")} z\u00A0nich`}
            >
              <Figure
                parts={[
                  [
                    formatNumber(creator.people),
                    plural(creator.people, "osoba", "osoby", "osób"),
                  ],
                ]}
              />
              <Below>
                {formatAnswers(creator.answers)}
                {creator.hours > 0
                  ? `, ${formatHours(creator.hours)} nauki`
                  : ""}
              </Below>
            </Section>
          )}

          {rankBand === null ? null : (
            <Section title="Na tle innych" lead="Jesteś wśród">
              <Figure
                parts={[[`${rankBand.toString()}%`, "najwytrwalszych"]]}
              />
              <Below>
                {"Liczą się czas nauki, odpowiedzi i\u00A0dni z\u00A0nauką."}
              </Below>
            </Section>
          )}
        </div>

        <footer className="mt-14 border-t border-(--hairline) pt-6 text-base">
          <Link
            href={SUMMER_2026.path}
            className="inline-block py-2 underline underline-offset-4"
          >
            Zobacz poprzedni Wrapped
          </Link>
        </footer>
      </div>
    </article>
  );
}
