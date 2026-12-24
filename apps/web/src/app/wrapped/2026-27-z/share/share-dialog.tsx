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

import { shareText } from "../story/captions";
import type { Semester } from "../story/semester";
import { posterDescription } from "./poster";
import type { Poster } from "./poster";
import type { PosterState } from "./use-poster";

const FILE_NAME = "testownik-wrapped.png";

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

function Option({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="grid gap-0.5">
        <span className="text-base font-medium">{label}</span>
        <span className="text-muted-foreground text-sm">{description}</span>
      </label>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        className="mt-1"
      />
    </div>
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
  const { poster, failed, options, setOptions } = state;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] sm:max-w-2xl">
        <div className="grid gap-6 sm:grid-cols-[minmax(0,17rem)_1fr]">
          {/* Its size must not come from the image: Safari lays it out before the image has one. */}
          <div className="relative grid aspect-9/16 h-[min(46dvh,30rem)] place-items-center justify-self-center overflow-hidden rounded-md bg-[#e9eff6] text-[#14337a] ring-1 ring-black/10 sm:h-[min(70dvh,30rem)]">
            {poster === null ? (
              failed ? (
                <p className="p-6 text-center">
                  Nie udało się utworzyć obrazka.
                </p>
              ) : (
                <Spinner className="size-7" />
              )
            ) : (
              // A local blob: there is nothing for the image optimizer to do.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={poster.url}
                alt={posterDescription(semester, options)}
                className="absolute inset-0 size-full"
              />
            )}
          </div>
          <div className="flex flex-col gap-5">
            <div className="grid gap-1 pr-8">
              <DialogTitle className="text-xl font-semibold">
                Udostępnij semestr
              </DialogTitle>
              <DialogDescription className="text-base">
                Same sumy, chyba że włączysz coś więcej. Imienia, nazw quizów i
                pytań nie ma tu nigdy.
              </DialogDescription>
            </div>
            {semester.rankBand === null ? null : (
              <Option
                label="Miejsce na tle innych"
                description={`${semester.rankBand.toString()}% najwytrwalszych`}
                checked={options.rank}
                onChange={(rank) => {
                  setOptions({ ...options, rank });
                }}
              />
            )}
            {semester.grid === null ? null : (
              <Option
                label="Godziny i tygodnie"
                description="Prawdziwy układ gwiazd: widać, kiedy się uczysz."
                checked={options.activity}
                onChange={(activity) => {
                  setOptions({ ...options, activity });
                }}
              />
            )}
            <div className="mt-auto flex flex-wrap gap-2">
              <Button
                size="lg"
                disabled={poster === null}
                onClick={() => {
                  if (poster !== null) {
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
                disabled={poster === null}
                onClick={() => {
                  if (poster !== null) {
                    download(poster);
                  }
                }}
              >
                <DownloadIcon />
                Pobierz
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
