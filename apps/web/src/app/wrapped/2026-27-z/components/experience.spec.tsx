import { useQueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { WrappedData } from "@testownik/core/wrapped/types";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { API_URL } from "@/lib/api";
import { server } from "@/test-utils/mocks/server";
import { Providers } from "@/test-utils/providers";
import { generateTestToken } from "@/test-utils/token-factory";

import { people } from "../test-data/reports";
import { WrappedExperience } from "./wrapped-experience";

vi.mock("../fonts", () => ({
  digits: { variable: "", style: { fontFamily: "Doto" } },
}));
// Drawing needs a real canvas. What is printed is tested with the poster.
vi.mock("../share/use-poster", () => ({
  usePoster: () => ({
    posters: {},
    failed: false,
    kinds: ["numbers", "hours"],
    kind: "numbers",
    setKind: vi.fn(),
    rank: false,
    setRank: vi.fn(),
  }),
}));
vi.mock("./chart-canvas", () => ({ ChartCanvas: () => null }));

const { motion } = vi.hoisted(() => ({ motion: { reduced: true } }));
vi.mock("../../2025-26-l/use-prefers-reduced-motion", () => ({
  usePrefersReducedMotion: () => motion.reduced,
}));

beforeEach(() => {
  motion.reduced = true;
  Element.prototype.scrollIntoView = vi.fn();
});

async function open(answer: () => Response) {
  server.use(http.get(`${API_URL}/wrapped/`, answer));
  render(
    <Providers accessToken={await generateTestToken()}>
      <WrappedExperience />
    </Providers>,
  );
}

const report = (data: WrappedData) => () => HttpResponse.json(data);
const missing = (code: string) => () =>
  HttpResponse.json(
    {
      type: "client_error",
      errors: [{ code, detail: "Not available.", attr: null }],
    },
    { status: 404 },
  );

describe("before the story", () => {
  it.each(["wrapped_not_open", "wrapped_disabled"])(
    "leads to the previous edition: %s",
    async (code) => {
      await open(missing(code));
      const link = await screen.findByRole("link", {
        name: "Zobacz poprzedni Wrapped",
      });
      expect(link).toHaveAttribute("href", "/wrapped/2025-26-l");
    },
  );

  it("says when it opens", async () => {
    await open(missing("wrapped_not_open"));
    expect(await screen.findByText(/najwcześniej 1 marca/)).toBeVisible();
  });

  it("does not call an unknown term switched off", async () => {
    await open(missing("wrapped_unknown_term"));
    expect(
      await screen.findByText("Tego semestru jeszcze tu nie ma"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/wyłączony/)).not.toBeInTheDocument();
  });

  it("does not show another term's report", async () => {
    await open(report({ ...people.typical, term: "2025/26-L" }));
    expect(
      await screen.findByText(/nie jest jeszcze gotowy/),
    ).toBeInTheDocument();
  });

  it("has a page for a semester without answers", async () => {
    await open(report({ is_empty: true, term: "2026/27-Z", season: null }));
    expect(
      await screen.findByText(/nie ma tu żadnej odpowiedzi/),
    ).toBeInTheDocument();
  });

  it("asks to sign in and comes back to this edition", () => {
    render(
      <Providers>
        <WrappedExperience />
      </Providers>,
    );
    expect(screen.getByRole("link", { name: /zaloguj się/i })).toHaveAttribute(
      "href",
      "/login?redirect=%2Fwrapped%2F2026-27-z",
    );
  });
});

describe("while it is open", () => {
  function Refresh() {
    const client = useQueryClient();
    return (
      <button
        onClick={() => {
          void client.invalidateQueries();
        }}
      >
        refresh
      </button>
    );
  }

  it("stays when a refresh in the background fails", async () => {
    let requests = 0;
    server.use(
      http.get(`${API_URL}/wrapped/`, () => {
        requests++;
        return requests === 1
          ? HttpResponse.json(people.typical)
          : missing("wrapped_disabled")();
      }),
    );
    render(
      <Providers accessToken={await generateTestToken()}>
        <WrappedExperience />
        <Refresh />
      </Providers>,
    );
    await screen.findByRole("heading", { name: "Czas nauki" });
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => {
      expect(requests).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.getByRole("heading", { name: "Czas nauki" }),
    ).toBeInTheDocument();
  });
});

describe("the page without motion", () => {
  it("has every fact of the film", async () => {
    await open(report(people.typical));
    for (const title of [
      "Czas nauki",
      "Odpowiedzi",
      "Skuteczność",
      "Godziny",
      "Tygodnie",
      "Quizy",
      "Najtrudniejsze pytanie",
      "Twoje quizy u innych",
      "Na tle innych",
    ]) {
      expect(
        await screen.findByRole("heading", { name: title }),
      ).toBeInTheDocument();
    }
  });

  it("hides the names of quizzes", async () => {
    await open(report(people.typical));
    expect(await screen.findByText("Fizyka 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Ukryj nazwy quizów" }));
    expect(screen.queryByText("Fizyka 1")).not.toBeInTheDocument();
    expect(screen.queryByText(/Analiza/)).not.toBeInTheDocument();
    expect(screen.getByText("Quiz 2")).toBeInTheDocument();
  });

  it("never shows a question without its picture", async () => {
    const data = structuredClone(people.typical);
    if (data.hardest_question != null) {
      data.hardest_question.text = "Co widać na rysunku?";
      data.hardest_question.image = "https://example.com/picture.png";
    }
    await open(report(data));
    const image = await screen.findByAltText("Ilustracja do pytania");
    fireEvent.error(image);
    expect(screen.queryByText("Co widać na rysunku?")).not.toBeInTheDocument();
    expect(
      screen.getByText(/pytanie z obrazkiem z quizu „Analiza/),
    ).toBeInTheDocument();
  });

  it("replaces the film when WebGL is missing", async () => {
    motion.reduced = false;
    await open(report(people.typical));
    expect(
      await screen.findByText(/nie może pokazać przelotu/),
    ).toBeInTheDocument();
  });
});
