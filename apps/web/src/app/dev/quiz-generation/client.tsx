"use client";

import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import type { AIAvailableModel } from "@/lib/ai/models";
import { getQuizService, getUserService } from "@/services";
import type {
  QuizGenerationDifficulty,
  QuizGenerationJob,
  QuizGenerationStage,
} from "@/services/quiz-generation.service";
import {
  ACTIVE_GENERATION_STATUSES,
  MAX_PDF_FILES,
  getQuizGenerationService,
} from "@/services/quiz-generation.service";

const POLL_INTERVAL_MS = 1000;

const STAGE_LABELS: Record<QuizGenerationStage, string> = {
  queued: "Czeka w kolejce",
  reading_pdf: "Czytanie plików PDF",
  checking_quota: "Sprawdzanie limitów AI",
  generating: "Generowanie pytań",
  finishing: "Składanie quizu",
  done: "Gotowe",
  failed: "Błąd",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function QuizGenerationLabClient() {
  const [files, setFiles] = useState<File[]>([]);
  const [questionCount, setQuestionCount] = useState(10);
  const [difficulty, setDifficulty] =
    useState<QuizGenerationDifficulty>("medium");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<AIAvailableModel[]>([]);
  const [job, setJob] = useState<QuizGenerationJob | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savedQuizId, setSavedQuizId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isActive = job !== null && ACTIVE_GENERATION_STATUSES.has(job.status);

  // Load the OpenAI models this account may pick, and resume an unfinished job after a reload.
  useEffect(() => {
    void getUserService()
      .getAIModels()
      .then((response) => {
        // Quiz generation calls OpenAI and Anthropic; the backend refuses a provider without a key.
        setModels(response.models.filter((item) => item.provider !== "xai"));
      })
      .catch(() => {
        setModels([]);
      });
    void getQuizGenerationService()
      .listJobs()
      .then((jobs) => {
        const active = jobs.find((item) =>
          ACTIVE_GENERATION_STATUSES.has(item.status),
        );
        if (active !== undefined) {
          setJob(active);
        }
      })
      .catch(() => {
        // Listing is a convenience; the form still works without it.
      });
  }, []);

  // Poll the job until it finishes.
  const jobId = job?.id;
  useEffect(() => {
    if (jobId === undefined || !isActive) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const next = await getQuizGenerationService().getJob(jobId);
        if (cancelled) {
          return;
        }
        setJob(next);
        if (ACTIVE_GENERATION_STATUSES.has(next.status)) {
          pollTimer.current = setTimeout(() => void poll(), POLL_INTERVAL_MS);
        }
      } catch (error) {
        if (!cancelled) {
          setRequestError(errorMessage(error));
          pollTimer.current = setTimeout(
            () => void poll(),
            POLL_INTERVAL_MS * 3,
          );
        }
      }
    };
    pollTimer.current = setTimeout(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (pollTimer.current !== null) {
        clearTimeout(pollTimer.current);
      }
    };
  }, [jobId, isActive]);

  const start = async () => {
    if (files.length === 0) {
      return;
    }
    setSubmitting(true);
    setRequestError(null);
    setSavedQuizId(null);
    try {
      setJob(
        await getQuizGenerationService().start({
          pdfs: files,
          questionCount,
          difficulty,
          model,
        }),
      );
    } catch (error) {
      setRequestError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const save = async () => {
    const result = job?.result;
    if (result === undefined || result === null) {
      return;
    }
    setSaving(true);
    setRequestError(null);
    try {
      const quiz = await getQuizService().createQuiz({
        title: result.title,
        description: result.description,
        questions: result.questions,
      });
      setSavedQuizId(quiz.id);
    } catch (error) {
      setRequestError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <Card>
        <CardHeader>
          <CardTitle>Generowanie quizu z PDF</CardTitle>
          <CardDescription>
            Strona testowa (tylko w trybie deweloperskim). Backend potrzebuje
            workera:{" "}
            <code>
              python manage.py db_worker --backend background --queue-name
              &apos;*&apos;
            </code>{" "}
            i <code>BACKGROUND_TASKS_INLINE=False</code>, aby postęp był
            widoczny.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="pdf">
              Pliki PDF (do {MAX_PDF_FILES}, każdy maks. 10 MB, razem 25 MB)
            </Label>
            <Input
              id="pdf"
              type="file"
              multiple
              accept="application/pdf,.pdf"
              disabled={isActive}
              onChange={(event) => {
                setFiles(
                  [...(event.target.files ?? [])].slice(0, MAX_PDF_FILES),
                );
              }}
            />
            {files.length === 0 ? null : (
              <ul className="text-muted-foreground list-disc pl-5 text-sm">
                {files.map((item) => (
                  <li key={`${item.name}-${item.size.toString()}`}>
                    {item.name} ({(item.size / 1024 / 1024).toFixed(1)} MB)
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="count">Liczba pytań (1–50)</Label>
              <Input
                id="count"
                type="number"
                min={1}
                max={50}
                value={questionCount}
                disabled={isActive}
                onChange={(event) => {
                  setQuestionCount(Number(event.target.value));
                }}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="difficulty">Trudność</Label>
              <select
                id="difficulty"
                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                value={difficulty}
                disabled={isActive}
                onChange={(event) => {
                  setDifficulty(event.target.value as QuizGenerationDifficulty);
                }}
              >
                <option value="easy">Łatwy</option>
                <option value="medium">Średni</option>
                <option value="hard">Trudny</option>
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="model">Model (silver/gold)</Label>
              <select
                id="model"
                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                value={model}
                disabled={isActive}
                onChange={(event) => {
                  setModel(event.target.value);
                }}
              >
                <option value="">Domyślny / z ustawień</option>
                {models.map((item) => (
                  <option key={item.model} value={item.model}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Button
            disabled={files.length === 0 || isActive || submitting}
            onClick={() => void start()}
          >
            {submitting ? "Wysyłanie…" : "Generuj"}
          </Button>
          {requestError === null ? null : (
            <p className="text-destructive text-sm">{requestError}</p>
          )}
        </CardContent>
      </Card>

      {job === null ? null : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {STAGE_LABELS[job.stage]}
              <Badge variant="outline">{job.status}</Badge>
            </CardTitle>
            <CardDescription>
              {job.files.map((item) => item.name).join(", ")} ·{" "}
              {job.question_count} pytań · {job.difficulty}
              {job.model === null ? "" : ` · ${job.model}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Progress value={job.progress} />
            <p className="text-muted-foreground text-sm">
              {job.progress}%
              {job.files_total > 1
                ? ` · pliki: ${job.files_done.toString()}/${job.files_total.toString()}`
                : ""}
              {job.calls_total > 0
                ? ` · wywołania modelu: ${job.calls_done.toString()}/${job.calls_total.toString()}`
                : ""}
            </p>
            {job.error === null ? null : (
              <p className="text-destructive text-sm">
                {job.error.code}: {job.error.message}
              </p>
            )}
            {job.result === undefined || job.result === null ? null : (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{job.result.title}</p>
                    <p className="text-muted-foreground text-sm">
                      {job.result.description}
                    </p>
                  </div>
                  {savedQuizId === null ? (
                    <Button disabled={saving} onClick={() => void save()}>
                      {saving ? "Zapisywanie…" : "Zapisz jako quiz"}
                    </Button>
                  ) : (
                    <a
                      className="text-sm underline"
                      href={`/quiz/${savedQuizId}`}
                    >
                      Otwórz zapisany quiz
                    </a>
                  )}
                </div>
                <ol className="flex list-decimal flex-col gap-3 pl-5">
                  {job.result.questions.map((item) => (
                    <li key={item.id}>
                      <p>
                        {item.text}{" "}
                        <Badge variant="secondary">{item.type}</Badge>
                      </p>
                      <ul className="mt-1 list-disc pl-5 text-sm">
                        {item.answers.map((answer) => (
                          <li
                            key={answer.id}
                            className={answer.is_correct ? "font-semibold" : ""}
                          >
                            {answer.text}
                            {answer.is_correct ? " ✓" : ""}
                          </li>
                        ))}
                      </ul>
                      {item.explanation === "" ? null : (
                        <p className="text-muted-foreground mt-1 text-sm">
                          {item.explanation}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
