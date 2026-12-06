"use client";

import { SquarePlusIcon } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const guideTitle = "Jak dodać Testownik jako aplikację internetową?";

const installationGuides = [
  {
    title: "iPhone - Safari",
    steps: [
      "Otwórz Testownik w Safari.",
      "Stuknij ikonę udostępniania. Jeśli jej nie widzisz, otwórz menu strony i wybierz „Udostępnij”.",
      "Wybierz „Do ekranu początkowego”. Jeśli tej opcji nie ma na liście, włącz ją w „Edytuj czynności”.",
      "Jeśli widzisz przełącznik otwierania strony jako aplikacji, włącz go. Stuknij „Dodaj”.",
    ],
  },
  {
    title: "Android - Chrome",
    steps: [
      "Otwórz Testownik w Chrome.",
      "Stuknij menu z trzema kropkami.",
      "Wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”, zależnie od wersji Chrome.",
      "Jeśli pojawi się wybór, stuknij „Zainstaluj” i postępuj zgodnie z instrukcjami na ekranie.",
    ],
  },
  {
    title: "Komputer (Windows, macOS, Linux) - Chrome",
    steps: [
      "Otwórz Testownik w Chrome.",
      "Kliknij ikonę instalacji po prawej stronie paska adresu albo otwórz menu z trzema kropkami, wybierz „Przesyłaj, zapisuj i udostępniaj”, a następnie „Zainstaluj Testownik Solvro…”.",
      "Potwierdź, klikając „Zainstaluj”.",
    ],
  },
  {
    title: "Komputer (Windows, macOS, Linux) - Microsoft Edge",
    steps: [
      "Otwórz Testownik w Edge.",
      "Kliknij ikonę instalacji w pasku adresu albo otwórz menu z trzema kropkami, wybierz „Aplikacje”, a następnie „Zainstaluj Testownik Solvro”.",
      "Potwierdź, klikając „Zainstaluj”.",
    ],
  },
  {
    title: "Mac - Safari",
    steps: [
      "Otwórz Testownik w Safari na macOS Sonoma 14 lub nowszym.",
      "Kliknij ikonę udostępniania w prawym górnym rogu Safari.",
      "Wybierz „Dodaj do Docka”.",
      "Kliknij „Dodaj”.",
    ],
  },
];

export function PwaInstallGuide() {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            variant="outline"
            size="icon"
            aria-label={guideTitle}
            title={guideTitle}
          />
        }
      >
        <SquarePlusIcon aria-hidden="true" />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader className="pr-8">
          <DialogTitle>{guideTitle}</DialogTitle>
          <DialogDescription>
            Dodaj Testownik z poziomu przeglądarki, aby uruchamiać go z ikony.
            Wybierz swoje urządzenie i przeglądarkę.
          </DialogDescription>
        </DialogHeader>
        <Accordion>
          {installationGuides.map(({ title, steps }) => (
            <AccordionItem key={title} value={title}>
              <AccordionTrigger>{title}</AccordionTrigger>
              <AccordionContent>
                <ol className="list-decimal space-y-2 pl-5">
                  {steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </DialogContent>
    </Dialog>
  );
}
