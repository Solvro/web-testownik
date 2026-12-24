"use client";

import { DownloadIcon, Share2Icon } from "lucide-react";
import { useId } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { env } from "@/env";
import { cn } from "@/lib/utils";

import { shareText } from "../story/captions";
import type { Semester } from "../story/semester";
import { posterDescription } from "./poster";
import type { Poster, PosterKind } from "./poster";
import type { PosterState } from "./use-poster";

const FILE_NAME = "testownik-wrapped.png";

const KINDS: Record<PosterKind, string> = {
  numbers: "Same liczby",
  hours: "Z wykresem godzin",
};

function download({ url }: Poster): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = FILE_NAME;
  link.click();
}

async function share(poster: Poster, text: string): Promise<void> {
  const files = [new File([poster.blob], FILE_NAME, { type: "image/png" })];
  // Older browsers have neither, whatever the types say.
  const { canShare } = navigator as Partial<Navigator>;
  if (canShare?.call(navigator, { files, text }) === true) {
    try {
      await navigator.share({ files, text });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
    }
  }
  download(poster);
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Obrazek pobrany, a opis czeka w schowku.");
  } catch {
    toast.success("Obrazek pobrany.");
  }
}

/** One image to choose, shown exactly as it would be shared. */
function Choice({
  semester,
  state,
  value,
}: {
  semester: Semester;
  state: PosterState;
  value: PosterKind;
}) {
  const { posters, failed, kind, kinds, setKind, rank } = state;
  const poster = posters[value];
  const isAlone = kinds.length === 1;
  return (
    <label className="group grid min-w-0 cursor-pointer content-start gap-2 text-center">
      <input
        type="radio"
        name="wrapped-poster"
        className="sr-only"
        checked={kind === value}
        onChange={() => {
          setKind(value);
        }}
      />
      {/* Its size must not come from the image: Safari lays it out before the image has one. */}
      <span className="group-has-checked:ring-primary relative mx-auto grid aspect-9/16 w-full max-w-[calc(min(38dvh,24rem)*9/16)] place-items-center overflow-hidden rounded-lg bg-[#e9eff6] text-[#14337a] ring-1 ring-black/15 group-has-checked:ring-3 group-has-focus-visible:outline-2 group-has-focus-visible:outline-offset-4 group-has-focus-visible:outline-current">
        {poster === undefined ? (
          failed ? (
            <span className="p-4">Nie udało się utworzyć obrazka.</span>
          ) : (
            <Spinner className="size-7" />
          )
        ) : (
          // A local blob: there is nothing for the image optimizer to do.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={poster.url}
            alt={posterDescription(semester, { kind: value, rank })}
            className="absolute inset-0 size-full"
          />
        )}
      </span>
      {isAlone ? null : (
        <span className="text-base font-medium">{KINDS[value]}</span>
      )}
    </label>
  );
}

export function ShareDialog({
  semester,
  state,
  open,
  onOpenChange,
}: {
  semester: Semester;
  state: PosterState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { posters, kind, kinds, rank, setRank } = state;
  const poster = posters[kind];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-lg">
        <div className="grid gap-1 pr-8">
          <DialogTitle className="text-xl font-semibold">
            Udostępnij semestr
          </DialogTitle>
          <DialogDescription className="text-base text-pretty">
            {kinds.length === 1
              ? "Imienia, nazw quizów i pytań nie ma tu nigdy."
              : "Wykres pokazuje, o których godzinach i w których tygodniach się uczysz. Imienia, nazw quizów i pytań nie ma tu nigdy."}
          </DialogDescription>
        </div>
        <fieldset
          className={cn("grid gap-3", kinds.length > 1 && "grid-cols-2")}
        >
          <legend className="sr-only">Który obrazek?</legend>
          {kinds.map((value) => (
            <Choice
              key={value}
              semester={semester}
              state={state}
              value={value}
            />
          ))}
        </fieldset>
        {semester.rankBand === null ? null : (
          <div className="flex min-h-11 items-center justify-between gap-4">
            <label htmlFor={id} className="text-base">
              Dodaj miejsce na tle innych: {semester.rankBand}% najwytrwalszych
            </label>
            <Switch id={id} checked={rank} onCheckedChange={setRank} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="lg"
            disabled={poster === undefined}
            onClick={() => {
              if (poster !== undefined) {
                void share(
                  poster,
                  shareText(semester, env.NEXT_PUBLIC_SITE_URL),
                );
              }
            }}
          >
            <Share2Icon />
            Udostępnij
          </Button>
          <Button
            size="lg"
            variant="outline"
            disabled={poster === undefined}
            onClick={() => {
              if (poster !== undefined) {
                download(poster);
              }
            }}
          >
            <DownloadIcon />
            Pobierz
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
