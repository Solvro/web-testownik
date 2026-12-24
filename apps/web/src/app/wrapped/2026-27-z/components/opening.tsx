import { Button } from "@/components/ui/button";

import { createCaption } from "../story/captions";
import type { Semester } from "../story/semester";

/** The distant light. CSS alone keeps it alive, so the film can rest. */
export function OpeningLight() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-[34.5%] left-1/2 size-0 landscape:top-[52.5%] landscape:left-[68%]"
    >
      <span className="winter-pulse absolute -top-24 -left-24 size-48 rounded-full bg-[radial-gradient(circle,rgb(255_206_128/42%),rgb(255_186_104/13%)_26%,transparent_68%)]" />
      <span className="absolute -top-[3px] -left-[3px] size-1.5 rounded-full bg-[#ffdca0]" />
    </div>
  );
}

/** Title and choices. The same while the film loads and when it is ready. */
export function Opening({
  semester,
  startRef,
  onStart,
  onPage,
}: {
  semester: Semester;
  startRef?: React.Ref<HTMLButtonElement>;
  /** Missing while the film is still loading. */
  onStart?: () => void;
  onPage: () => void;
}) {
  const { text, note } = createCaption("start", semester);
  return (
    <>
      <h1 className="text-4xl leading-tight font-bold text-balance lg:text-5xl [@media(max-height:500px)]:text-2xl">
        {text}
      </h1>
      <p className="mt-3 text-lg text-pretty text-(--mist) lg:text-[1.3125rem]">
        {note}
      </p>
      <div className="pointer-events-auto mt-6 flex flex-wrap items-center gap-2 [@media(max-height:500px)]:mt-3">
        <Button
          size="lg"
          ref={startRef}
          className="bg-(--gold) px-7 text-lg text-(--night) hover:bg-(--gold)/85"
          disabled={onStart === undefined}
          onClick={onStart}
        >
          Lecimy
        </Button>
        <Button
          size="lg"
          variant="ghost"
          className="text-base text-(--starlight) hover:bg-white/10 hover:text-(--starlight) dark:hover:bg-white/10"
          onClick={onPage}
        >
          Wersja bez animacji
        </Button>
      </div>
    </>
  );
}
