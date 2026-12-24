import type { Situation } from "@solvro/feedback/mock";

/** The everyday situations; the mock's other ones are listed by their code. */
export const MAIN_SITUATIONS: {
  value: Situation;
  label: string;
  description: string;
}[] = [
  {
    value: "works",
    label: "Wysłane",
    description: "Zgłoszenie trafia do moderacji.",
  },
  {
    value: "slow",
    label: "Wolno",
    description: "Usługa odpowiada z opóźnieniem.",
  },
  {
    value: "offline",
    label: "Offline",
    description: "Przeglądarka nie ma połączenia.",
  },
  {
    value: "answer_lost",
    label: "Zgubiona odpowiedź",
    description:
      "Zgłoszenie dochodzi, ale odpowiedź nie. Zmień tekst i wyślij jeszcze raz.",
  },
  {
    value: "too_many_reports",
    label: "Limit zgłoszeń",
    description: "Za dużo zgłoszeń w krótkim czasie.",
  },
  {
    value: "server_error",
    label: "Błąd serwera",
    description: "Usługa odpowiada błędem.",
  },
  {
    value: "preview_reviewed",
    label: "Podgląd zmian, z moderacją",
    description: "Strona to podgląd pull requesta.",
  },
  {
    value: "preview_direct",
    label: "Podgląd zmian, od razu",
    description: "Sam tekst staje się od razu komentarzem w pull requeście.",
  },
];

/** Templates to try; the button hides where it would cover the page's controls. */
export const ROUTES = [
  "/quizzes",
  "/quiz/[quizId]",
  "/quiz/[quizId]/stats",
  "/edit-quiz/[quizId]",
  "/grades",
  "/profile",
  "/admin/ai",
  "/wrapped",
];

/** The widget's own sample person, so that covering their data shows here too. */
export const SAMPLE_PERSON = {
  id: "0b0f2f0e-5f0a-4a56-9a35-3f1a2f6d1c11",
  name: "Ada Przykładowa",
  email: "ada.przykladowa@example.com",
};
