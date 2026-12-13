import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import JSZip from "jszip";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";

import { ImportQuizPageClient as ImportQuizPage } from "@/app/import-quiz/client";
import { mockLegacyQuiz, mockQuiz } from "@/test-utils/mocks/quiz-mock";
import { server } from "@/test-utils/mocks/server";
import { Providers } from "@/test-utils/providers";
import { generateTestToken } from "@/test-utils/token-factory";

const setup = async () => {
  const user = userEvent.setup();
  const token = await generateTestToken();

  render(
    <Providers accessToken={token}>
      <ImportQuizPage />
    </Providers>,
  );

  const switchToJson = async () => {
    await user.click(screen.getByRole("tab", { name: /tekst/i }));
  };

  const switchToFile = async () => {
    await user.click(screen.getByRole("tab", { name: /^plik$/i }));
  };

  const clickImport = async () => {
    await user.click(screen.getByRole("button", { name: /importuj/i }));
  };

  // eslint-disable-next-line unicorn/consistent-function-scoping
  const inputJson = (text: string) => {
    fireEvent.change(screen.getByLabelText(/json/i), {
      target: { value: text },
    });
  };

  const uploadJsonFile = async (content: string, name: string) => {
    const fileInput = screen.getByLabelText(/Plik JSON z quizem/i);
    const file = new File([content], name, { type: "application/json" });
    await user.upload(fileInput, file);
  };

  return {
    user,
    switchToFile,
    switchToJson,
    clickImport,
    inputJson,
    uploadJsonFile,
  };
};

/** Imports a ZIP of text files from the tab for older question banks. */
async function importZip(files: Record<string, string>) {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) {
    zip.file(name, content);
  }
  const { user, clickImport } = await setup();
  await user.click(screen.getByRole("tab", { name: /stara wersja/i }));
  await user.upload(
    screen.getByLabelText(/zip/i),
    new File([await zip.generateAsync({ type: "arraybuffer" })], "q.zip", {
      type: "application/zip",
    }),
  );
  await user.type(screen.getByLabelText("Nazwa"), "Stara baza");
  await clickImport();
}

describe("ImportQuizPage", () => {
  describe("json import", () => {
    it("should show error if invalid json", async () => {
      const { clickImport, inputJson, switchToJson } = await setup();

      await switchToJson();
      inputJson("{ invalid json");
      await clickImport();

      expect(
        await screen.findByText(/Wystąpił błąd podczas parsowania JSON/i),
      ).toBeVisible();
    });

    it("should submit valid JSON", async () => {
      const { clickImport, inputJson, switchToJson } = await setup();

      await switchToJson();
      inputJson(JSON.stringify(mockQuiz));
      await clickImport();

      expect(
        await screen.findByRole("heading", {
          name: new RegExp(
            String.raw`quiz\s+„${mockQuiz.title}”\s+został\s+zaimportowany`,
            "i",
          ),
        }),
      ).toBeVisible();
    });

    it("should show error if text input is empty", async () => {
      const { clickImport, switchToJson } = await setup();

      await switchToJson();
      await clickImport();

      expect(await screen.findByText(/wklej quiz/i)).toBeVisible();
    });

    it("should submit valid legacy JSON", async () => {
      const { clickImport, inputJson, switchToJson } = await setup();

      await switchToJson();
      inputJson(JSON.stringify(mockLegacyQuiz));
      await clickImport();

      expect(
        await screen.findByRole("heading", {
          name: new RegExp(
            String.raw`quiz\s+„${mockLegacyQuiz.title}”\s+został\s+zaimportowany`,
            "i",
          ),
        }),
      ).toBeVisible();
    });
    it("should correctly handle image_url and image fields preservation", async () => {
      let capturedBody:
        | {
            questions: {
              image_url?: string;
              image?: string;
              answers: { image_url?: string; image?: string }[];
            }[];
          }
        | undefined;
      server.use(
        http.post("*/quizzes/", async ({ request }) => {
          const body = (await request.json()) as {
            questions: {
              image_url?: string;
              image?: string;
              answers: { image_url?: string; image?: string }[];
            }[];
          };
          capturedBody = body;
          return HttpResponse.json({
            id: "new-id",
            ...body,
          });
        }),
      );

      const { clickImport, inputJson, switchToJson } = await setup();

      const mixedQuiz = {
        title: "Mixed Image Quiz",
        description: "Testing image fields",
        questions: [
          {
            id: "q1",
            text: "Legacy Image",
            image: "legacy.png",
            answers: [
              {
                id: "a1",
                text: "A",
                is_correct: true,
                order: 1,
                image: "legacy_ans.png",
              },
            ],
            order: 1,
            type: "single_choice",
            open_matching: "exact",
          },
          {
            id: "q2",
            text: "New Image URL",
            image_url: "new.png",
            answers: [{ id: "a2", text: "A", is_correct: true, order: 1 }],
            order: 2,
            type: "single_choice",
            open_matching: "exact",
          },
          {
            id: "q3",
            text: "Both Fields",
            image: "legacy_clobber.png",
            image_url: "correct_url.png",
            answers: [{ id: "a3", text: "A", is_correct: true, order: 1 }],
            order: 3,
            type: "single_choice",
            open_matching: "exact",
          },
        ],
      };

      await switchToJson();
      inputJson(JSON.stringify(mixedQuiz));
      await clickImport();

      expect(
        await screen.findByRole("heading", {
          name: /quiz „Mixed Image Quiz” został zaimportowany/i,
        }),
      ).toBeVisible();

      expect(capturedBody).toBeDefined();
      expect(capturedBody?.questions[0].image_url).toBe("legacy.png");
      expect(capturedBody?.questions[0].image).toBeUndefined();
      expect(capturedBody?.questions[0].answers[0].image_url).toBe(
        "legacy_ans.png",
      );
      expect(capturedBody?.questions[0].answers[0].image).toBeUndefined();
      expect(capturedBody?.questions[1].image_url).toBe("new.png");
      expect(capturedBody?.questions[2].image_url).toBe("correct_url.png");
    });
  });

  describe("file import", () => {
    it("should show error if no file is selected", async () => {
      const { switchToFile, clickImport } = await setup();

      await switchToFile();
      await clickImport();

      expect(screen.getByText(/wybierz plik z quizem/i)).toBeVisible();
    });

    it("should show error when uploading file with invalid json", async () => {
      const { switchToFile, clickImport, uploadJsonFile } = await setup();

      await switchToFile();
      await uploadJsonFile("{ invalid json", "invalid.json");
      await clickImport();

      expect(
        await screen.findByText(/Wystąpił błąd podczas wczytywania pliku/i),
      ).toBeVisible();
    });

    it("should accept valid file", async () => {
      const { switchToFile, clickImport, uploadJsonFile } = await setup();

      await switchToFile();
      await uploadJsonFile(JSON.stringify(mockQuiz), "valid.json");
      await clickImport();

      expect(
        await screen.findByRole("heading", {
          name: new RegExp(
            String.raw`quiz\s+„${mockQuiz.title}”\s+został\s+zaimportowany`,
            "i",
          ),
        }),
      ).toBeVisible();
    });

    it("should accept valid legacy file", async () => {
      const { switchToFile, clickImport, uploadJsonFile } = await setup();

      await switchToFile();
      await uploadJsonFile(JSON.stringify(mockLegacyQuiz), "legacy.json");
      await clickImport();

      expect(
        await screen.findByRole("heading", {
          name: new RegExp(
            String.raw`quiz\s+„${mockLegacyQuiz.title}”\s+został\s+zaimportowany`,
            "i",
          ),
        }),
      ).toBeVisible();
    });
  });

  describe("text file import", () => {
    const gaps =
      "Y221\nStolicą Polski jest {wybór 1}, a Niemiec {wybór 2}.\nKraków;;Warszawa\nBerlin;;Monachium";

    it("names the files it skipped, except those macOS adds", async () => {
      await importZip({
        "baza/001.txt": "X010\nIle to 2 + 2?\n3\n4\n5",
        "baza/002.txt": gaps,
        "__MACOSX/baza/._001.txt": "junk",
      });
      expect(
        await screen.findByRole("heading", { name: /zaimportowany/ }),
      ).toBeVisible();
      expect(
        screen.getByText(
          "Pominięto 1 plik: 002.txt. Pytania z lukami (typ Y) nie są obsługiwane.",
        ),
      ).toBeVisible();
    });

    it("says nothing when every file was read", async () => {
      await importZip({ "001.txt": "X010\nIle to 2 + 2?\n3\n4\n5" });
      expect(
        await screen.findByRole("heading", { name: /zaimportowany/ }),
      ).toBeVisible();
      expect(screen.queryByText(/Pominięto/)).not.toBeInTheDocument();
    });

    it("explains an import without any question", async () => {
      await importZip({ "002.txt": gaps });
      await userEvent.click(
        await screen.findByRole("button", { name: "Pokaż szczegóły" }),
      );
      expect(
        await screen.findByText(/Pominięto 1 plik: 002.txt/),
      ).toBeVisible();
    });
  });

  it("should show error on API error", async () => {
    server.use(http.post("*/quizzes/", () => HttpResponse.error()));
    const { clickImport, inputJson, switchToJson } = await setup();

    await switchToJson();
    inputJson(JSON.stringify(mockQuiz));
    await clickImport();

    expect(
      await screen.findByText(/wystąpił błąd podczas importowania quizu/i),
    ).toBeVisible();
  });
});
