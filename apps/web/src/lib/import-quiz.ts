import { inferChoiceType } from "@testownik/core/quiz/question";
import type {
  Answer,
  Question,
  QuestionType,
  Quiz,
} from "@testownik/core/quiz/types";
import JSZip from "jszip";
import type React from "react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { plural } from "@/components/quiz/editor/version-history";
import { validateLegacyQuiz } from "@/components/quiz/helpers/legacy-quiz-validation";
import { validateQuiz } from "@/components/quiz/helpers/quiz-validation";
import {
  migrateLegacyQuiz,
  normalizeAnswerOrder,
  normalizeQuestionTypeFields,
} from "@/lib/migration";
import { getImageService, getQuizService } from "@/services";
import type { LegacyQuiz } from "@/types/quiz-legacy";

const trueFalseStrings = {
  prawda: true,
  tak: true,
  true: true,
  fałsz: false,
  nie: false,
  false: false,
};

function trueFalseValue(text: string): boolean | undefined {
  const labels: Partial<Record<string, boolean>> = trueFalseStrings;
  return labels[text.toLowerCase()];
}

function isTrueFalseAnswerPair(answers: Answer[]): boolean {
  return (
    answers.length === 2 &&
    answers.filter((answer) => answer.is_correct).length === 1 &&
    answers.some((answer) => trueFalseValue(answer.text) === true) &&
    answers.some((answer) => trueFalseValue(answer.text) === false)
  );
}

/** The type fields of a text question; `type` is for all but true/false. */
function txtQuestionTypeFields(
  answers: Answer[],
  isTrueFalse: boolean,
  type: QuestionType,
) {
  if (isTrueFalse) {
    answers.sort(
      (a, b) => Number(trueFalseValue(b.text)) - Number(trueFalseValue(a.text)),
    );
    for (const [index, answer] of answers.entries()) {
      answer.order = index + 1;
    }
  }
  return {
    type: isTrueFalse ? ("true_false" as const) : type,
    open_matching: "exact" as const,
  };
}

/** Whether the questions carry the older `question` field for their text. */
function isLegacyFormat(data: unknown): boolean {
  const questions = (data as { questions?: unknown } | null)?.questions;
  return (
    Array.isArray(questions) &&
    questions.some(
      (question: unknown) =>
        typeof question === "object" &&
        question !== null &&
        "question" in question,
    )
  );
}

export type UploadType = "file" | "json" | "legacy";

interface JsonCodeEditor {
  getValue: () => string;
}

const parseQTemplate = (
  lines: string[],
  filename: string,
  index: number,
): Question | null => {
  // Validate template format
  const templateLine = lines[0]?.trim();
  if (!templateLine.startsWith("QQ")) {
    console.error(
      `Error in file ${filename}. Template does not start with QQ. Skipping.`,
    );
    return null;
  }

  // Extract correctness indicators (1/0) from the template
  const templateParts = templateLine.split(";")[0]; // Ignore parts after semicolon
  const segmenter = new Intl.Segmenter();
  const correctness = Array.from(
    segmenter.segment(templateParts.slice(2)),
    ({ segment }) => segment,
  ); // Remove "QQ" and split into individual characters

  // Validate correctness indicators
  if (!correctness.every((c) => c === "1" || c === "0")) {
    console.error(
      `Error in file ${filename}. Invalid correctness indicators. Skipping.`,
    );
    return null;
  }

  // Extract question text from the second line
  const questionLine = lines[1]?.trim();
  const questionMatch = /^(\d+)\.\t(.*)/.exec(questionLine); // Match number, period, tab, and question text
  if (questionMatch === null) {
    console.error(
      `Error in file ${filename}. Invalid question format. Skipping.`,
    );
    return null;
  }
  const questionText = questionMatch[2];

  // Extract answers from subsequent lines
  const answers: Answer[] = [];
  for (let index_ = 2; index_ < lines.length; index_++) {
    const answerLine = lines[index_]?.trim();
    const answerMatch = /^\t?\(([a-z])\)\s+(.*)/.exec(answerLine); // Match optional tab, "(letter)", and answer text
    if (answerMatch !== null) {
      const answerIndex = answers.length; // Determine the index of the answer based on its position
      answers.push({
        id: crypto.randomUUID(),
        order: answerIndex + 1,
        text: answerMatch[2], // The answer text
        is_correct: correctness[answerIndex] === "1", // Check if it's correct
      });
    } else if (answerLine) {
      console.error(
        `Error in file ${filename} at line ${String(index_ + 1)}. Invalid answer format. Skipping.`,
      );
    }
  }

  // Ensure that the number of answers matches the correctness indicators
  if (answers.length !== correctness.length) {
    console.error(
      `Error in file ${filename}. Mismatch between answers and correctness indicators. Skipping.`,
    );
    return null;
  }

  return {
    id: crypto.randomUUID(),
    order: index,
    text: questionText,
    answers,
    // The app this format comes from shows one correct answer as single choice.
    ...txtQuestionTypeFields(
      answers,
      isTrueFalseAnswerPair(answers),
      inferChoiceType(answers),
    ),
    explanation: "",
  };
};

export const parseQuestion = (
  lines: string[],
  filename: string,
  index: number,
): Question | null => {
  if (lines.length < 2) {
    console.error(`Error in file ${filename}. Not enough lines. Skipping.`);
    return null;
  }
  const template = lines[0]?.trim();
  const segmenter = new Intl.Segmenter();
  const questionLinesCount = Array.from(
    segmenter.segment(template),
    ({ segment }) => segment,
  ).filter((c) => c.toLowerCase() === "x").length;

  if (!template) {
    console.error(`Error in file ${filename}. Template not found. Skipping.`);
    return null;
  } else if (template.startsWith("QQ")) {
    return parseQTemplate(lines, filename, index);
  } else if (!["x", "y"].includes(template[0].toLowerCase())) {
    console.error(
      `Error in file ${filename}. Template not recognized. Skipping.`,
    );
    return null;
  } else if (
    Array.from(
      segmenter.segment(template.slice(questionLinesCount)),
      ({ segment }) => segment,
    ).some((c) => c !== "0" && c !== "1")
  ) {
    console.error(
      `Error in file ${filename}. Template not recognized. Skipping.`,
    );
    return null;
  }

  let question = lines.slice(1, questionLinesCount + 1).join("\n");

  // Extract number from filename
  const filenameNumberMatch = /^0*(\d+)/.exec(filename);
  if (filenameNumberMatch !== null) {
    const filenameNumber = filenameNumberMatch[1];
    // Remove the number from the beginning of the question if it matches the filename number
    // [\s\S] instead of a dot, so the remaining lines of the question are kept
    const questionNumberMatch = /^0*(\d+)\.\s*(0*\d+\.\s*)?([\s\S]*)/.exec(
      question,
    );
    if (questionNumberMatch?.[1] === filenameNumber) {
      question = questionNumberMatch[3];
    }
  }

  const answers: Answer[] = [];
  for (
    let s = questionLinesCount + 1;
    s < Math.min(lines.length, template.length + 1);
    s++
  ) {
    if (!lines[s] || lines[s]?.trim() === "") {
      continue;
    }
    try {
      answers.push({
        id: crypto.randomUUID(),
        order: answers.length + 1,
        text: lines[s]?.trim(),
        is_correct: template[s - 1] === "1",
      });
    } catch (error_) {
      console.error(
        `Error in file ${filename} at line ${String(s)}. Replacing the unknown value with False. Error: ${error_ instanceof Error ? error_.message : String(error_)}`,
      );
      answers.push({
        id: crypto.randomUUID(),
        order: answers.length + 1,
        text: lines[s]?.trim(),
        is_correct: false,
      });
    }
  }

  const isTrueFalse =
    (template.toUpperCase().endsWith("X01") ||
      template.toUpperCase().endsWith("X10")) &&
    isTrueFalseAnswerPair(answers);

  return {
    id: crypto.randomUUID(),
    order: index,
    text: question,
    answers,
    // The format does not say whether only one answer can be correct, so
    // single choice would give away more than the author wrote.
    ...txtQuestionTypeFields(answers, isTrueFalse, "multiple_choice"),
    explanation: "",
  };
};

interface TextFiles {
  questions: Question[];
  images: Map<string, File>;
  skipped: SkippedFile[];
}

/** A text file which gave no question. */
interface SkippedFile {
  name: string;
  /** A question with gaps to fill from lists, which Testownik has no type for. */
  hasGaps: boolean;
}

const MAX_SKIPPED_NAMES = 5;

/** What to tell the user about skipped files, or null when there are none. */
export function describeSkippedFiles(skipped: SkippedFile[]): string | null {
  if (skipped.length === 0) {
    return null;
  }
  const names = skipped
    .slice(0, MAX_SKIPPED_NAMES)
    .map(({ name }) => name)
    .join(", ");
  const rest = skipped.length - MAX_SKIPPED_NAMES;
  return [
    `Pominięto ${String(skipped.length)} ${plural(skipped.length, "plik", "pliki", "plików")}: ${names}${rest > 0 ? ` i jeszcze ${String(rest)}` : ""}.`,
    skipped.some(({ hasGaps }) => hasGaps)
      ? "Pytania z lukami (typ Y) nie są obsługiwane."
      : "",
  ]
    .join(" ")
    .trim();
}

/** Adds the question in a text file to `result`, or the file as skipped. */
function addTextFile(
  result: TextFiles,
  lines: string[],
  path: string,
  index: number,
) {
  const question = parseQuestion(lines, path, index);
  if (question === null) {
    result.skipped.push({
      name: path.split("/").pop() ?? path,
      hasGaps: /^y\d/i.test(lines[0] ?? ""),
    });
  } else {
    result.questions.push(question);
  }
}

/** Files macOS adds to archives and folders, which hold no questions. */
function isSystemFile(path: string) {
  return (
    path.startsWith("__MACOSX/") ||
    path.split("/").pop()?.startsWith("._") === true
  );
}

/**
 * Get MIME type from file extension
 */
const getMimeTypeFromExtension = (extension: string | undefined): string => {
  switch (extension) {
    case "png": {
      return "image/png";
    }
    case "gif": {
      return "image/gif";
    }
    case "webp": {
      return "image/webp";
    }
    case "avif": {
      return "image/avif";
    }
    case undefined:
    case "jpg":
    case "jpeg":
    default: {
      return "image/jpeg";
    }
  }
};

const getExtensionFromMimeType = (mimeType: string): string => {
  switch (mimeType) {
    case "image/png": {
      return "png";
    }
    case "image/gif": {
      return "gif";
    }
    case "image/webp": {
      return "webp";
    }
    case "image/avif": {
      return "avif";
    }
    case "image/jpeg":
    default: {
      return "jpg";
    }
  }
};

const DATA_IMAGE_URL_PATTERN =
  /^data:(image\/(?:avif|gif|jpeg|png|webp));base64,([a-z\d+/=\s]+)$/i;

const dataImageUrlToFile = (dataUrl: string, filenamePrefix: string): File => {
  const match = DATA_IMAGE_URL_PATTERN.exec(dataUrl);
  if (match === null) {
    throw new Error("Nieprawidłowy format zdjęcia base64.");
  }

  const [, mimeType, base64Data] = match;
  const binary = atob(base64Data.replaceAll(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.codePointAt(index) ?? 0;
  }

  return new File(
    [bytes],
    `${filenamePrefix}.${getExtensionFromMimeType(mimeType)}`,
    {
      type: mimeType,
    },
  );
};

const isDataImageUrl = (value: string | null | undefined): value is string =>
  typeof value === "string" && DATA_IMAGE_URL_PATTERN.test(value);

export const countDataUrlImages = (quiz: Quiz): number =>
  quiz.questions.reduce((total, question) => {
    const questionImageCount = isDataImageUrl(question.image_url) ? 1 : 0;
    const answerImageCount = question.answers.filter((answer) =>
      isDataImageUrl(answer.image_url),
    ).length;

    return total + questionImageCount + answerImageCount;
  }, 0);

interface UploadDataUrlImagesOptions {
  uploadImage?: (file: File) => Promise<string>;
  onProgress?: (current: number, total: number) => void;
  shouldSkip?: () => boolean;
}

export const uploadDataUrlImages = async (
  quiz: Quiz,
  optionsOrUploadImage?:
    | UploadDataUrlImagesOptions
    | ((file: File) => Promise<string>),
): Promise<Quiz> => {
  const options =
    typeof optionsOrUploadImage === "function"
      ? { uploadImage: optionsOrUploadImage }
      : (optionsOrUploadImage ?? {});
  const uploadImage =
    options.uploadImage ??
    (async (file: File): Promise<string> => {
      const uploadResult = await getImageService().upload(file);
      return uploadResult.data.id;
    });
  const total = countDataUrlImages(quiz);
  let current = 0;

  if (total === 0) {
    return quiz;
  }

  const markProgress = () => {
    current++;
    options.onProgress?.(current, total);
  };

  const questions = [];

  for (const [questionIndex, question] of quiz.questions.entries()) {
    let preparedQuestion = { ...question };

    if (isDataImageUrl(question.image_url)) {
      if (options.shouldSkip?.() === true) {
        preparedQuestion = {
          ...preparedQuestion,
          image_url: null,
          image_upload: null,
        };
      } else {
        const uploadId = await uploadImage(
          dataImageUrlToFile(
            question.image_url,
            `question-${String(questionIndex + 1)}`,
          ),
        );
        preparedQuestion = {
          ...preparedQuestion,
          image_url: null,
          image_upload: uploadId,
        };
      }
      markProgress();
    }

    const answers = [];

    for (const [answerIndex, answer] of question.answers.entries()) {
      if (!isDataImageUrl(answer.image_url)) {
        answers.push(answer);
        continue;
      }

      if (options.shouldSkip?.() === true) {
        answers.push({
          ...answer,
          image_url: null,
          image_upload: null,
        });
        markProgress();
        continue;
      }

      const uploadId = await uploadImage(
        dataImageUrlToFile(
          answer.image_url,
          `answer-${String(questionIndex + 1)}-${String(answerIndex + 1)}`,
        ),
      );

      answers.push({
        ...answer,
        image_url: null,
        image_upload: uploadId,
      });
      markProgress();
    }

    questions.push({ ...preparedQuestion, answers });
  }

  return {
    ...quiz,
    questions,
  };
};

export const extractImagesToUpload = (
  questions: Question[],
): { type: "question" | "answer"; id: string; filename: string }[] => {
  const imagesToUpload: {
    type: "question" | "answer";
    id: string;
    filename: string;
  }[] = [];

  for (const q of questions) {
    const qImageMatches = q.text.matchAll(/\[img\](.*?)\[\/img\]/g);
    for (const match of qImageMatches) {
      imagesToUpload.push({
        type: "question",
        id: q.id,
        filename: match[1],
      });
    }

    for (const a of q.answers) {
      const aImageMatches = a.text.matchAll(/\[img\](.*?)\[\/img\]/g);
      for (const match of aImageMatches) {
        imagesToUpload.push({
          type: "answer",
          id: a.id,
          filename: match[1],
        });
      }
    }
  }
  return imagesToUpload;
};

export const useImportQuiz = () => {
  const [uploadType, setUploadType] = useState<UploadType>("legacy");
  const [fileNameInput, setFileNameInput] = useState<string | null>(null);
  const [fileNameLegacy, setFileNameLegacy] = useState<string | null>(null);
  const [directoryName, setDirectoryName] = useState<string | null>(null);
  const [directoryFiles, setDirectoryFiles] = useState<File[]>([]);
  const [quizTitle, setQuizTitle] = useState<string>("");
  const [quizDescription, setQuizDescription] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileLegacyRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const monacoEditorRef = useRef<JsonCodeEditor | null>(null);
  const [legacyContent, setLegacyContent] = useState<string>("");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  /** The text files left out of the import, for the summary after it. */
  const [skippedNotice, setSkippedNotice] = useState<string | null>(null);

  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const stopUploadRef = useRef(false);

  const handleDirectorySelect = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = event.target.files;
    if (files !== null && files.length > 0) {
      const filesArray = [...files];
      const directoryPath = filesArray[0].webkitRelativePath.split("/")[0];
      setDirectoryName(directoryPath);
      setDirectoryFiles(filesArray);
      setFileNameLegacy(null);
      setFileNameInput(null);
      if (fileLegacyRef.current !== null) {
        fileLegacyRef.current.value = "";
      }
    } else {
      setDirectoryName(null);
    }
  };

  const handleFileDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.dataTransfer.files.length > 0) {
      const file = event.dataTransfer.files[0];
      switch (uploadType) {
        case "file": {
          if (fileInputRef.current !== null) {
            fileInputRef.current.files = event.dataTransfer.files;
          }
          setFileNameLegacy(null);
          setFileNameInput(file.name);
          break;
        }
        case "legacy": {
          if (fileLegacyRef.current !== null) {
            fileLegacyRef.current.files = event.dataTransfer.files;
          }
          setFileNameLegacy(file.name);
          setFileNameInput(null);

          break;
        }
        case "json": {
          // No usage
          break;
        }
      }
      setDirectoryName(null);
      setDirectoryFiles([]);
      if (directoryInputRef.current !== null) {
        directoryInputRef.current.value = "";
      }
    }
  };

  const handleDragOverFile = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const items = event.dataTransfer.items;
    switch (uploadType) {
      case "file": {
        event.dataTransfer.dropEffect =
          items.length === 1 &&
          items[0].kind === "file" &&
          items[0].type === "application/json"
            ? "copy"
            : "none";
        break;
      }
      case "legacy": {
        event.dataTransfer.dropEffect =
          items.length === 1 &&
          items[0].kind === "file" &&
          [
            "application/zip",
            "application/zip-compressed",
            "application/x-zip-compressed",
            "multipart/x-zip",
          ].includes(items[0].type)
            ? "copy"
            : "none";
        break;
      }
      case "json": {
        // No usage
        break;
      }
    }
  };

  const handleDirectoryDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer.items.length === 0) {
      return;
    }
    const item = event.dataTransfer.items[0];
    const entry = item.webkitGetAsEntry();
    if (entry?.isDirectory === true) {
      const directory = entry as FileSystemDirectoryEntry;
      const reader = directory.createReader();
      const files: File[] = [];
      const readAllEntries = async (
        directoryReader: FileSystemDirectoryReader,
      ): Promise<FileSystemEntry[]> => {
        return new Promise((resolve) => {
          const allEntries: FileSystemEntry[] = [];
          const read = () => {
            directoryReader.readEntries((entries) => {
              if (entries.length > 0) {
                allEntries.push(...entries);
                read();
              } else {
                resolve(allEntries);
              }
            });
          };
          read();
        });
      };

      const getFile = async (fileEntry: FileSystemFileEntry): Promise<File> => {
        return new Promise((resolve) => {
          fileEntry.file(resolve);
        });
      };

      const readDirectoryRecursively = async (
        directoryReader: FileSystemDirectoryReader,
      ) => {
        const entries = await readAllEntries(directoryReader);
        for (const entryItem of entries) {
          if (entryItem.isFile) {
            const fileEntry = entryItem as FileSystemFileEntry;
            const file = await getFile(fileEntry);
            files.push(file);
          } else if (entryItem.isDirectory) {
            const directoryEntry = entryItem as FileSystemDirectoryEntry;
            const subReader = directoryEntry.createReader();
            await readDirectoryRecursively(subReader);
          }
        }
      };

      void (async () => {
        await readDirectoryRecursively(reader);
        setDirectoryFiles(files);
        setDirectoryName(directory.name);
        setFileNameLegacy(null);
        if (fileInputRef.current !== null) {
          fileInputRef.current.value = "";
        }
      })();
    } else {
      setError("Wybrano niepoprawny folder.");
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;

    switch (uploadType) {
      case "file": {
        const fileInput = files?.[0];
        if (fileInput === undefined) {
          setFileNameInput(null);
        } else {
          setFileNameInput(fileInput.name);
          setFileNameLegacy(null);
          setDirectoryName(null);
          setError(null);
        }
        break;
      }

      case "legacy": {
        if (files !== null && files.length > 0) {
          const fileLegacy = files[0];
          setFileNameLegacy(fileLegacy.name);
          setFileNameInput(null);
          setDirectoryName(null);
          setDirectoryFiles([]);
          if (directoryInputRef.current !== null) {
            directoryInputRef.current.value = "";
          }
        } else {
          setFileNameLegacy(null);
        }
        break;
      }

      case "json": {
        // No usage
        break;
      }
    }
  };

  const processDirectory = async (files: File[]): Promise<TextFiles> => {
    const result: TextFiles = {
      questions: [],
      images: new Map(),
      skipped: [],
    };
    let index = 1;

    for (const file of files) {
      if (isSystemFile(file.name)) {
        continue;
      }
      if (file.name.endsWith(".txt")) {
        let content;
        try {
          content = await detectEncodingAndReadFile(file);
        } catch (error_) {
          console.error(
            `Error reading file ${file.name}: ${error_ instanceof Error ? error_.message : String(error_)}`,
          );
          result.skipped.push({ name: file.name, hasGaps: false });
          continue;
        }
        const lines = content.split("\n").map((line) => line.trim());
        addTextFile(result, lines, file.name, index++);
      } else {
        const extension = file.name.split(".").pop()?.toLowerCase();
        const mimeType = getMimeTypeFromExtension(extension);
        const normalizedFile =
          mimeType === file.type
            ? file
            : new File([file], file.name, { type: mimeType });
        result.images.set(file.name, normalizedFile);
      }
    }
    return result;
  };

  const processZip = async (file: File): Promise<TextFiles> => {
    const result: TextFiles = {
      questions: [],
      images: new Map(),
      skipped: [],
    };
    const zip = await JSZip.loadAsync(file);
    let index = 1;

    for (const filename of Object.keys(zip.files)) {
      if (isSystemFile(filename)) {
        continue;
      }
      if (filename.endsWith(".txt")) {
        const fileData = zip.file(filename);
        if (fileData == null) {
          continue;
        }
        const content = await fileData.async("uint8array");
        let lines;
        try {
          const decoder = new TextDecoder("utf-8", { fatal: true });
          lines = decoder
            .decode(content)
            .split("\n")
            .map((line) => line.trim());
        } catch {
          const decoder = new TextDecoder("windows-1250");
          lines = decoder
            .decode(content)
            .split("\n")
            .map((line) => line.trim());
        }
        addTextFile(result, lines, filename, index++);
      } else {
        const fileData = zip.file(filename);
        if (fileData !== null) {
          const blob = await fileData.async("blob");
          const extension = filename.split(".").pop()?.toLowerCase();
          const type = getMimeTypeFromExtension(extension);
          const simpleFilename = filename.split("/").pop() ?? filename;
          const imageFile = new File([blob], simpleFilename, { type });
          result.images.set(simpleFilename, imageFile);
        }
      }
    }
    return result;
  };

  const processFiles = async (): Promise<TextFiles> => {
    if (directoryFiles.length > 0) {
      return processDirectory(directoryFiles);
    } else if (fileLegacyRef.current?.files?.[0] === undefined) {
      throw new Error("Nie wybrano pliku ani folderu.");
    } else {
      return processZip(fileLegacyRef.current.files[0]);
    }
  };

  const setErrorAndNotify = (message: string, detail?: string | null) => {
    setError(message);
    setErrorDetail(detail ?? null);
    toast.error(message);
    setLoading(false);
    setIsUploading(false);
  };

  const submitImport = async (data: Quiz) => {
    try {
      const { id, ...rest } = data;
      const result = await getQuizService().createQuiz(rest);

      setQuiz(result);
      setErrorDetail(null);
    } catch (importError) {
      console.error("Błąd importowania quizu:", importError);
      const detail =
        importError instanceof Error && importError.message
          ? importError.message
          : String(importError);

      setError("Wystąpił błąd podczas importowania quizu.");
      setErrorDetail(detail.length > 0 ? detail : null);
    }
  };

  const uploadDataUrlImagesWithProgress = async (quizData: Quiz) => {
    const total = countDataUrlImages(quizData);
    if (total === 0) {
      return quizData;
    }

    setIsUploading(true);
    stopUploadRef.current = false;
    setUploadProgress({ current: 0, total });

    try {
      return await uploadDataUrlImages(quizData, {
        shouldSkip: () => stopUploadRef.current,
        onProgress: (current, total_) => {
          setUploadProgress({ current, total: total_ });
        },
      });
    } finally {
      setIsUploading(false);
    }
  };

  const processAndSubmitImport = async (data: unknown) => {
    const validationError = validateQuiz(data);
    if (validationError === null) {
      type RawAnswer = Omit<Answer, "id" | "order"> & {
        order?: number;
      };
      type RawQuestion = Omit<
        Question,
        "id" | "order" | "answers" | "type" | "open_matching"
      > &
        Partial<Pick<Question, "type" | "open_matching">> & {
          shuffle_answers?: unknown;
          multiple?: boolean;
          order?: number;
          answers: RawAnswer[];
        };
      type RawQuiz = Omit<Quiz, "questions"> & {
        questions: RawQuestion[];
        comment?: string;
      };

      const { comment, ...quizData } = data as RawQuiz;

      if (comment != null && comment !== "") {
        toast.info("Komentarz do quizu", {
          description: comment,
          duration: 10_000,
        });
      }

      const normalizedQuiz: Quiz = {
        ...quizData,
        questions: quizData.questions.map((q, qIndex) => {
          const { image: qImage, multiple, shuffle_answers, ...qRest } = q;
          const typeFields = normalizeQuestionTypeFields({
            ...qRest,
            multiple,
          });
          return {
            ...qRest,
            image_url: q.image_url ?? qImage,
            order: q.order ?? qIndex + 1,
            answers: normalizeAnswerOrder(
              typeFields.type,
              q.answers.map((a, aIndex) => {
                const { image: aImage, ...aRest } = a;
                return {
                  ...aRest,
                  image_url: a.image_url ?? aImage,
                  order: a.order ?? aIndex + 1,
                };
              }),
            ),
            ...typeFields,
          };
        }),
      } as Quiz;

      await submitImport(await uploadDataUrlImagesWithProgress(normalizedQuiz));
      return;
    }
    const legacyError = validateLegacyQuiz(data);
    if (legacyError === null) {
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      const { quiz: migratedQuiz } = migrateLegacyQuiz(data as LegacyQuiz);
      const postMigrationError = validateQuiz(migratedQuiz);
      if (postMigrationError !== null) {
        setErrorAndNotify(`Błąd migracji quizu legacy: ${postMigrationError}`);
        return;
      }
      await submitImport(await uploadDataUrlImagesWithProgress(migratedQuiz));
      return;
    }

    // Each format reports against its own fields.
    setErrorAndNotify(
      `Nieprawidłowy format quizu. ${isLegacyFormat(data) ? legacyError : validationError}`,
    );
  };

  const handleSkipImages = () => {
    stopUploadRef.current = true;
  };

  const handleImport = async () => {
    setError(null);
    setErrorDetail(null);
    setSkippedNotice(null);
    setLoading(true);
    switch (uploadType) {
      case "file": {
        const file = fileInputRef.current?.files?.[0];
        if (file === undefined) {
          setErrorAndNotify("Wybierz plik z quizem.");
          return;
        }
        try {
          const text = await file.text();
          await processAndSubmitImport(JSON.parse(text));
        } catch (fileError) {
          if (fileError instanceof Error) {
            setErrorAndNotify(
              `Wystąpił błąd podczas wczytywania pliku: ${fileError.message}`,
            );
          } else {
            setErrorAndNotify("Wystąpił błąd podczas wczytywania pliku.");
          }
          console.error("Błąd podczas wczytywania pliku:", fileError);
        }

        break;
      }
      case "json": {
        const editorInput = monacoEditorRef.current?.getValue();
        if (editorInput == null || editorInput.trim() === "") {
          setErrorAndNotify("Wklej quiz w formie tekstu.");
          setLoading(false);
          return;
        }
        try {
          await processAndSubmitImport(JSON.parse(editorInput));
        } catch (parseError) {
          if (parseError instanceof Error) {
            setErrorAndNotify(
              `Wystąpił błąd podczas parsowania JSON: ${parseError.message}`,
            );
          } else {
            setErrorAndNotify(
              `Wystąpił błąd podczas parsowania JSON: ${String(parseError)}`,
            );
          }
          console.error("Błąd podczas parsowania JSON:", parseError);
        }

        break;
      }
      case "legacy": {
        if (fileNameLegacy == null && directoryName == null) {
          setErrorAndNotify("Nie wybrano pliku ani folderu.");
          setLoading(false);
          return;
        }
        if (!quizTitle.trim()) {
          setErrorAndNotify("Nie podano nazwy quizu.");
          setLoading(false);
          return;
        }

        try {
          const { questions, images, skipped } = await processFiles();
          const skippedMessage = describeSkippedFiles(skipped);
          setSkippedNotice(skippedMessage);

          if (questions.length === 0) {
            setError("Nie znaleziono pytań w wybranych plikach.");
            setErrorDetail(skippedMessage);
            setLoading(false);
            return;
          }

          const imagesToUpload = extractImagesToUpload(questions);

          if (imagesToUpload.length > 0) {
            setIsUploading(true);
            stopUploadRef.current = false;

            const uniqueFilenames = new Set(
              imagesToUpload.map((item) => item.filename),
            );
            setUploadProgress({ current: 0, total: uniqueFilenames.size });
            const filenameToUploadId = new Map<string, string>();

            let processedCount = 0;
            for (const filename of uniqueFilenames) {
              // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
              if (stopUploadRef.current) {
                break;
              }

              const simpleFilename = filename.split("/").pop() ?? filename;
              const imageFile = images.get(simpleFilename);

              if (imageFile == null) {
                console.warn(`Image file not found for ${filename}`);
                toast.warning(`Nie znaleziono pliku: ${simpleFilename}`);
              } else {
                try {
                  const uploadResult =
                    await getImageService().upload(imageFile);
                  filenameToUploadId.set(filename, uploadResult.data.id);
                } catch (error_) {
                  console.error(`Failed to upload image ${filename}:`, error_);
                  toast.error(
                    `Nie udało się przesłać zdjęcia: ${simpleFilename}`,
                  );
                }
              }

              processedCount++;
              setUploadProgress({
                current: processedCount,
                total: uniqueFilenames.size,
              });
            }

            for (const item of imagesToUpload) {
              const uploadId = filenameToUploadId.get(item.filename);
              if (uploadId == null) {
                continue;
              }

              const question = questions.find((q) => {
                if (item.type === "question") {
                  return q.id === item.id;
                }
                return q.answers.some((a) => a.id === item.id);
              });

              if (question != null) {
                if (item.type === "question") {
                  question.image_upload = uploadId;
                  question.text = question.text.replaceAll(
                    `[img]${item.filename}[/img]`,
                    "",
                  );
                  question.text = question.text.trim();
                } else {
                  const answer = question.answers.find((a) => a.id === item.id);
                  if (answer != null) {
                    answer.image_upload = uploadId;
                    answer.text = answer.text.replaceAll(
                      `[img]${item.filename}[/img]`,
                      "",
                    );
                    answer.text = answer.text.trim();
                  }
                }
              }
            }

            setIsUploading(false);
          }

          const quizData = {
            title: quizTitle,
            description: quizDescription,
            questions,
          };

          const importedQuiz = await getQuizService().createQuiz(quizData);
          setQuiz(importedQuiz);
        } catch (error_) {
          setErrorAndNotify(
            "Wystąpił błąd podczas przetwarzania plików.",
            error_ instanceof Error ? error_.message : String(error_),
          );
        }
        break;
      }
      // No default
    }
    setLoading(false);
  };

  async function detectEncodingAndReadFile(file: File): Promise<string> {
    const content = await file.arrayBuffer();
    try {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      return decoder.decode(content);
    } catch {
      const decoder = new TextDecoder("windows-1250");
      return decoder.decode(content);
    }
  }

  const handleUploadTypeChange = (type: UploadType) => {
    setUploadType(type);
    setError(null);
  };

  return {
    // States
    uploadType,
    fileNameInput,
    fileNameLegacy,
    error,
    loading,
    fileInputRef,
    fileLegacyRef,
    directoryInputRef,
    directoryName,
    quizTitle,
    quizDescription,
    quiz,
    skippedNotice,
    errorDetail,
    uploadProgress,
    isUploading,
    monacoEditorRef,
    legacyContent,

    // Functions
    handleFileDrop,
    handleDragOverFile,
    handleDirectoryDrop,
    handleDirectorySelect,
    handleUploadTypeChange,
    handleFileSelect,
    setQuizTitle,
    setQuizDescription,
    handleImport,
    handleSkipImages,
    setLegacyContent,
  };
};
