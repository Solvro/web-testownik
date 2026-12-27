import { useQueryClient } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { WrappedData } from "@testownik/core/wrapped/types";
import { HttpResponse, http } from "msw";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { API_URL } from "@/lib/api";
import { server } from "@/test-utils/mocks/server";
import { Providers } from "@/test-utils/providers";
import { generateTestToken } from "@/test-utils/token-factory";

import type { FilmProps } from "../film/props";
import { people } from "../test-data/reports";
import { WrappedExperience } from "./wrapped-experience";

vi.mock("next/image", () => ({ default: () => null }));

const film = vi.hoisted(() => ({
  isBroken: false,
  props: null as FilmProps | null,
}));
// The film itself is tested in film.spec.tsx.
vi.mock("../film/film", () => ({
  get Film() {
    if (film.isBroken) {
      throw new Error("offline");
    }
    function Film(props: FilmProps) {
      film.props = props;
      const { onProgress } = props;
      useEffect(() => {
        onProgress?.(1);
      }, [onProgress]);
      return (
        <>
          <p>film</p>
          <button type="button" onClick={props.onNumbers}>
            Wszystkie liczby
          </button>
        </>
      );
    }
    return Film;
  },
}));

const { motion } = vi.hoisted(() => ({ motion: { reduced: true } }));
vi.mock("../../2025-26-l/use-prefers-reduced-motion", () => ({
  usePrefersReducedMotion: () => motion.reduced,
}));

beforeEach(() => {
  motion.reduced = true;
  film.isBroken = false;
  film.props = null;
  vi.stubGlobal("scrollTo", vi.fn());
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function open(
  answer: () => Response | Promise<Response>,
  user: Parameters<typeof generateTestToken>[0] = {},
) {
  server.use(http.get(`${API_URL}/wrapped/`, answer));
  render(
    <Providers accessToken={await generateTestToken(user)}>
      <WrappedExperience />
    </Providers>,
  );
}

const profile = (default_photo: string | null) =>
  http.get(`${API_URL}/user/`, () => HttpResponse.json({ default_photo }));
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
  it("says when it is switched off", async () => {
    await open(missing("wrapped_disabled"));
    expect(
      await screen.findByText("Wrapped jest teraz wyłączony"),
    ).toBeInTheDocument();
  });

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
      await screen.findByText("Brak odpowiedzi w tym semestrze"),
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
    await screen.findByRole("heading", { name: "Semestr zimowy 2026/27" });
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => {
      expect(requests).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.getByRole("heading", { name: "Semestr zimowy 2026/27" }),
    ).toBeInTheDocument();
  });
});

const content = () =>
  screen.getByRole("article").textContent.replaceAll("\u00A0", " ");

describe("the page with all numbers", () => {
  it("has every fact", async () => {
    await open(report(people.typical));
    await screen.findByRole("article");
    for (const fact of [
      "47 godzin 12 minut nauki",
      "47 dni z nauką",
      "2 413 odpowiedzi",
      "52 sesje, średnio 46 odpowiedzi na sesję",
      "78% dobrze",
      "64% dobrze za pierwszym razem",
      "1 882 dobrze",
      "531 źle",
      "Najczęściej o 22:00",
      "Rekordowy tydzień: ",
      "Fizyka 18 godzin",
      "9 razy źle 3 razy dobrze",
      "Uczyło się z nich37 osób 5 120 odpowiedzi, 88 godzin nauki",
      "Jesteś wśród10% najwytrwalszych",
    ]) {
      expect(content()).toContain(fact);
    }
    expect(content()).not.toMatch(/godz\.|\bmin\b/);
  });

  it("gives the charts as tables too", async () => {
    await open(report(people.typical));
    const hours = await screen.findByRole("table", {
      name: "Odpowiedzi według godziny",
    });
    expect(within(hours).getAllByRole("rowheader")).toHaveLength(24);
    const weeks = screen.getByRole("table", {
      name: "Odpowiedzi według tygodnia",
    });
    expect(within(weeks).getAllByRole("rowheader")).toHaveLength(22);
  });

  it("leaves out what a report does not have", async () => {
    await open(report(people.light));
    await screen.findByRole("article");
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["Dobre i złe odpowiedzi", "Najwięcej czasu"]);
    expect(content()).toContain("2 dobrze 1 źle");
    expect(content()).not.toContain("%");
  });

  it("knows only the proportions of the hours without the weekly data", async () => {
    await open(report(people.noGrid));
    const hours = await screen.findByRole("table");
    expect(within(hours).getAllByText(/^\d+% odpowiedzi$/)).toHaveLength(24);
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
      screen.getByText(/Pytanie z obrazkiem z quizu „Analiza/),
    ).toBeInTheDocument();
  });

  it("copies the sentence where there is no share sheet", async () => {
    const writeText = vi.fn().mockResolvedValue(null);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await open(report(people.typical));
    fireEvent.click(await screen.findByRole("button", { name: "Udostępnij" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        expect.stringMatching(/47\u00A0godzin nauki\. http/),
      );
    });
    vi.unstubAllGlobals();
  });
});

describe("the film", () => {
  const gl = { getExtension: () => ({ loseContext: vi.fn() }) };
  const supportWebGL = (isSupported: boolean) => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      (isSupported ? gl : null) as unknown as null,
    );
  };

  beforeEach(() => {
    motion.reduced = false;
    supportWebGL(true);
  });

  it("shows that it loads while the report is on its way", async () => {
    let send = (_: Response) => {
      // Set below.
    };
    const answer = new Promise<Response>((resolve) => {
      send = resolve;
    });
    await open(async () => answer);
    expect(
      screen.getByRole("status", { name: "Wczytywanie" }),
    ).toBeInTheDocument();
    send(HttpResponse.json(people.typical));
    expect(await screen.findByText("film")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Wczytywanie" })).toBeNull();
  });

  describe("photo", () => {
    const OWN =
      "/_next/image?url=https%3A%2F%2Fexample.com%2Favatar.jpg&w=384&q=75";
    const USOS =
      "/_next/image?url=https%3A%2F%2Fexample.com%2Fusos.jpg&w=384&q=75";

    it("comes from USOS first, and from our own origin", async () => {
      server.use(profile("https://example.com/usos.jpg"));
      await open(report(people.typical), { account_type: "student" });
      await screen.findByText("film");
      await waitFor(() => {
        expect(film.props?.photos).toEqual([USOS, OWN]);
      });
    });

    it.each([null, "https://example.com/avatar.jpg"])(
      "is the profile picture when USOS has no other one (%s)",
      async (original) => {
        server.use(profile(original));
        await open(report(people.typical), { account_type: "student" });
        await screen.findByText("film");
        await waitFor(() => {
          expect(film.props?.photos).toEqual([OWN]);
        });
      },
    );

    it("is the profile picture for an account without USOS", async () => {
      server.use(profile("https://example.com/drawing.png"));
      await open(report(people.typical), { account_type: "email" });
      await screen.findByText("film");
      expect(film.props?.photos).toEqual([OWN]);
    });
  });

  it("opens by itself and gives way to the page and back", async () => {
    await open(report(people.typical));
    expect(await screen.findByText("film")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Wszystkie liczby" }));
    expect(
      screen.getByRole("heading", { name: "Semestr zimowy 2026/27" }),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Obejrzyj" }));
    expect(screen.getByText("film")).toBeInTheDocument();
    // From there the way out leads back to the numbers, too.
    act(() => {
      film.props?.onClose();
    });
    expect(
      screen.getByRole("heading", { name: "Semestr zimowy 2026/27" }),
    ).toHaveFocus();
  });

  it("keeps the page behind it still", async () => {
    await open(report(people.typical));
    await screen.findByText("film");
    await waitFor(() => {
      expect(document.querySelector("[data-opening]")).toHaveAttribute("inert");
    });
    const behind = [...document.body.children].filter(
      (element) => (element as HTMLElement).dataset.wrappedFilm === undefined,
    ) as HTMLElement[];
    expect(behind.every(({ inert }) => inert)).toBe(true);
    // A browser ignores the focus of anything inert, jsdom does not.
    const inertOnFocus: boolean[] = [];
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(() => {
      inertOnFocus.push(behind.some(({ inert }) => inert));
    });
    fireEvent.click(screen.getByRole("button", { name: "Wszystkie liczby" }));
    expect(inertOnFocus).toEqual([false]);
    expect(behind.some(({ inert }) => inert)).toBe(false);
  });

  it("waits to be asked when motion is reduced", async () => {
    motion.reduced = true;
    await open(report(people.typical));
    fireEvent.click(await screen.findByRole("button", { name: "Obejrzyj" }));
    expect(await screen.findByText("film")).toBeInTheDocument();
  });

  it("is replaced for good when WebGL is missing", async () => {
    supportWebGL(false);
    await open(report(people.typical));
    expect(
      await screen.findByText("Ta przeglądarka nie może pokazać filmu."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Obejrzyj" }),
    ).not.toBeInTheDocument();
  });

  it("can be tried again when it did not load", async () => {
    film.isBroken = true;
    await open(report(people.typical));
    expect(
      await screen.findByText("Nie udało się wczytać filmu."),
    ).toBeInTheDocument();
    film.isBroken = false;
    fireEvent.click(screen.getByRole("button", { name: "Obejrzyj" }));
    expect(await screen.findByText("film")).toBeInTheDocument();
  });

  it.each([
    ["missing", "Ta przeglądarka nie może pokazać filmu."],
    ["offline", "Nie udało się wczytać filmu."],
    ["lost", "Film został przerwany."],
  ] as const)("leads to the page when it fails: %s", async (reason, notice) => {
    await open(report(people.typical));
    await screen.findByText("film");
    act(() => {
      film.props?.onFail(reason);
    });
    expect(screen.getByRole("status")).toHaveTextContent(notice);
  });
});
