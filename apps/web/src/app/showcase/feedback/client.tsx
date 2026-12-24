"use client";

import { SITUATIONS, createMock } from "@solvro/feedback/mock";
import type { MockReport, Situation } from "@solvro/feedback/mock";
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useAppFeedback } from "@/components/feedback/feedback-context";
import type { FeedbackSettings } from "@/components/feedback/feedback-context";
import { isButtonInTheWay } from "@/components/feedback/feedback-rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { PlaygroundScenes } from "./scenes";
import { MAIN_SITUATIONS, ROUTES, SAMPLE_PERSON } from "./situations";

const OTHER_SITUATIONS = SITUATIONS.filter((situation) =>
  MAIN_SITUATIONS.every(({ value }) => value !== situation),
);

const PEOPLE = {
  session: "Z sesji Testownika",
  sample: "Zalogowana Ada Przykładowa",
  guest: "Gość",
  loading: "Sesja się wczytuje",
};

const THEMES = { light: "Jasny", dark: "Ciemny", system: "Systemowy" };

const unsubscribe = () => {
  // next-themes re-renders on its own.
};
const subscribeToNothing = () => unsubscribe;

type PersonChoice = keyof typeof PEOPLE;

function getPersonSettings(person: PersonChoice): Partial<FeedbackSettings> {
  switch (person) {
    case "session": {
      return {};
    }
    case "sample": {
      return { person: SAMPLE_PERSON };
    }
    case "guest": {
      return { person: null };
    }
    case "loading": {
      return { person: undefined };
    }
  }
}

function PlaygroundSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  const items = Object.entries(options).map(([key, name]) => ({
    value: key,
    label: name,
  }));

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function FeedbackPlaygroundClient() {
  const { replaceSettings, open } = useAppFeedback();
  const { theme, setTheme } = useTheme();
  // Only the browser knows the saved theme.
  const shownTheme = useSyncExternalStore(
    subscribeToNothing,
    () => theme ?? "system",
    () => "system",
  );
  // eslint-disable-next-line react/hook-use-state -- One mock for the whole visit.
  const [mock] = useState(() => createMock("works", { name: "Testownik" }));
  const [situation, setSituation] = useState<Situation>("works");
  const [person, setPerson] = useState<PersonChoice>("sample");
  const [route, setRoute] = useState(ROUTES[0]);
  const [reports, setReports] = useState<MockReport[]>([]);

  useEffect(() => {
    replaceSettings({
      ...mock.options,
      ...getPersonSettings(person),
      route,
      onSent: () => {
        setReports([...mock.reports]);
      },
    });
  }, [mock, person, route, situation, replaceSettings]);

  useEffect(
    () => () => {
      replaceSettings(null);
    },
    [replaceSettings],
  );

  const changeSituation = (next: Situation) => {
    mock.become(next);
    setSituation(next);
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>Playground zgłoszeń</h1>
            </CardTitle>
            <p className="text-muted-foreground text-sm">
              Prawdziwy formularz na udawanej usłudze. Nic nie opuszcza tej
              karty.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div
              role="radiogroup"
              aria-label="Sytuacja"
              className="flex flex-wrap gap-2"
            >
              {MAIN_SITUATIONS.map(({ value, label }) => (
                <Button
                  key={value}
                  size="sm"
                  role="radio"
                  aria-checked={situation === value}
                  variant={situation === value ? "default" : "outline"}
                  onClick={() => {
                    changeSituation(value);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
            <p className="text-muted-foreground text-sm" aria-live="polite">
              {MAIN_SITUATIONS.find(({ value }) => value === situation)
                ?.description ?? `Kod błędu: ${situation}`}
            </p>
            <PlaygroundSelect
              id="playground-situation"
              label="Pozostałe sytuacje"
              value={OTHER_SITUATIONS.includes(situation) ? situation : "none"}
              options={{
                none: "Wybierz kod...",
                ...Object.fromEntries(
                  OTHER_SITUATIONS.map((value) => [value, value]),
                ),
              }}
              onChange={(next) => {
                changeSituation(
                  next === "none" ? "works" : (next as Situation),
                );
              }}
            />
            <PlaygroundSelect
              id="playground-person"
              label="Osoba"
              value={person}
              options={PEOPLE}
              onChange={(next) => {
                setPerson(next as PersonChoice);
              }}
            />
            <PlaygroundSelect
              id="playground-route"
              label="Udawana strona"
              value={route}
              options={Object.fromEntries(ROUTES.map((path) => [path, path]))}
              onChange={setRoute}
            />
            {isButtonInTheWay(route) ? (
              <p className="text-muted-foreground text-sm">
                Tu przycisk zasłaniałby elementy strony, więc go nie ma.
                Formularz otwiera „Prześlij opinię” w menu.
              </p>
            ) : null}
            <PlaygroundSelect
              id="playground-theme"
              label="Motyw"
              value={shownTheme}
              options={THEMES}
              onChange={setTheme}
            />
            <Button className="w-full" onClick={open}>
              Otwórz formularz
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Odebrane zgłoszenia ({reports.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {reports.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                Tu pojawi się dokładnie to, co dostałaby usługa.
              </p>
            ) : (
              reports.toReversed().map(({ report }) => (
                <pre
                  key={report.id}
                  className="bg-muted max-h-80 overflow-auto rounded-md p-3 text-xs wrap-break-word whitespace-pre-wrap"
                >
                  {JSON.stringify(report, null, 2)}
                </pre>
              ))
            )}
          </CardContent>
        </Card>
      </div>
      <PlaygroundScenes />
    </div>
  );
}
