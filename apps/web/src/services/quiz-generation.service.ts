import { API_URL } from "@/lib/api";

import { BaseApiService } from "./base-api.service";

export type QuizGenerationStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed";

export type QuizGenerationStage =
  | "queued"
  | "reading_pdf"
  | "checking_quota"
  | "generating"
  | "finishing"
  | "done"
  | "failed";

export type QuizGenerationDifficulty = "easy" | "medium" | "hard";

export interface GeneratedAnswer {
  id: string;
  order: number;
  text: string;
  is_correct: boolean;
}

export interface GeneratedQuestion {
  id: string;
  order: number;
  text: string;
  explanation: string;
  type: "single_choice" | "multiple_choice";
  is_ai_generated: boolean;
  answers: GeneratedAnswer[];
}

export interface GeneratedQuiz {
  title: string;
  description: string;
  is_ai_generated: boolean;
  questions: GeneratedQuestion[];
}

export interface QuizGenerationJob {
  id: string;
  status: QuizGenerationStatus;
  stage: QuizGenerationStage;
  progress: number;
  calls_done: number;
  calls_total: number;
  files_done: number;
  files_total: number;
  question_count: number;
  difficulty: QuizGenerationDifficulty;
  model: string | null;
  files: { name: string; size: number }[];
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: {
    code: string;
    message: string;
    quota: Record<string, unknown> | null;
  } | null;
  result?: GeneratedQuiz | null;
}

export interface StartQuizGenerationInput {
  pdfs: File[];
  questionCount: number;
  difficulty: QuizGenerationDifficulty;
  model?: string;
}

/** Limits enforced by the backend. */
export const MAX_PDF_FILES = 5;

export const ACTIVE_GENERATION_STATUSES: ReadonlySet<QuizGenerationStatus> =
  new Set(["queued", "running"]);

/**
 * Client for the background PDF-to-quiz generation API.
 */
export class QuizGenerationService extends BaseApiService {
  async start(input: StartQuizGenerationInput): Promise<QuizGenerationJob> {
    const form = new FormData();
    for (const pdf of input.pdfs) {
      form.append("pdf_files", pdf);
    }
    form.append("question_count", input.questionCount.toString());
    form.append("difficulty", input.difficulty);
    if (input.model !== undefined && input.model !== "") {
      form.append("model", input.model);
    }
    const response = await this.postForm<QuizGenerationJob>(
      "ai/quiz-generation/",
      form,
    );
    return response.data;
  }

  async getJob(jobId: string): Promise<QuizGenerationJob> {
    const response = await this.get<QuizGenerationJob>(
      `ai/quiz-generation/${jobId}/`,
    );
    return response.data;
  }

  async listJobs(): Promise<QuizGenerationJob[]> {
    const response = await this.get<QuizGenerationJob[]>("ai/quiz-generation/");
    return response.data;
  }
}

let quizGenerationService: QuizGenerationService | null = null;

export function getQuizGenerationService(): QuizGenerationService {
  quizGenerationService ??= new QuizGenerationService(API_URL);
  return quizGenerationService;
}
