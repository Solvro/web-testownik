import type { Quiz } from "@testownik/core/quiz/types";
import { CheckIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ImageLoad } from "@/components/image-load";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ShareQuizDialog } from "@/components/quiz/share-quiz-dialog/share-quiz-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

interface QuizPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quiz: Quiz | null;
  type: "created" | "imported"; // To distinguish between created and imported quizzes
  /** What the user should know about the result, such as skipped questions. */
  notice?: string | null;
}

export function QuizPreviewDialog({
  open,
  onOpenChange,
  quiz,
  type,
  notice = null,
}: QuizPreviewDialogProps) {
  const [showShareDialog, setShowShareDialog] = useState(false);

  if (quiz == null) {
    return null;
  }

  const { id, title, description, questions } = quiz;
  const previewQuestions = questions.slice(0, 10);

  const handleShare = () => {
    setShowShareDialog(true);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={false} className="w-lg">
          <DialogHeader>
            <DialogTitle>
              {type === "created"
                ? `Quiz „${title}” został utworzony`
                : `Quiz „${title}” został zaimportowany`}
            </DialogTitle>
            <DialogDescription
              className={description ? "" : "sr-only"}
              render={<div />}
            >
              {description ? (
                <MarkdownRenderer className="prose-p:my-0 text-sm! text-inherit!">
                  {description}
                </MarkdownRenderer>
              ) : (
                "Podgląd quizu"
              )}
            </DialogDescription>
          </DialogHeader>
          {notice === null ? null : (
            <Alert>
              <TriangleAlertIcon />
              <AlertDescription className="wrap-anywhere">
                {notice}
              </AlertDescription>
            </Alert>
          )}
          <div className="space-y-2">
            <h5 className="text-muted-foreground text-sm font-semibold tracking-wide uppercase">
              Pytania{" "}
              {questions.length > 10
                ? `(pierwsze 10, łącznie ${questions.length.toString()})`
                : `(${questions.length.toString()})`}
            </h5>
            <ScrollArea>
              <div className="max-h-80">
                <ol className="space-y-3">
                  {previewQuestions.map((question, qi) => (
                    <li
                      key={question.id}
                      className="border-border/60 bg-card/40 hover:bg-card/55 rounded-md border p-3 shadow-sm transition"
                    >
                      <div className="mb-2 space-y-2">
                        <div className="flex items-start gap-2">
                          <span className="bg-primary/10 text-primary inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                            {qi + 1}
                          </span>
                          <MarkdownRenderer
                            className="prose-p:my-0 min-w-0 text-sm! leading-snug! font-medium"
                            enabled={question.is_markdown_enabled !== false}
                          >
                            {question.text}
                          </MarkdownRenderer>
                        </div>
                        <ImageLoad
                          url={question.image}
                          alt={question.text}
                          width={question.image_width}
                          height={question.image_height}
                          className="max-h-40 rounded border object-contain"
                        />
                      </div>
                      <ul className="grid gap-1.5 sm:grid-cols-2">
                        {question.answers.map((answer) => {
                          const correct = answer.is_correct;
                          return (
                            <li
                              key={answer.id}
                              className={`group relative flex items-start gap-2 rounded border px-2 py-1.5 text-xs ${
                                correct
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  : "border-border/50 bg-muted/40 text-muted-foreground"
                              }`}
                            >
                              <span
                                className={`mt-0.5 inline-flex size-4 items-center justify-center rounded-full border text-[10px] ${
                                  correct
                                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                                    : "border-destructive/40 bg-destructive/10 text-destructive"
                                }`}
                                aria-label={
                                  correct
                                    ? "Poprawna odpowiedź"
                                    : "Niepoprawna odpowiedź"
                                }
                              >
                                {correct ? (
                                  <CheckIcon
                                    className="size-3"
                                    strokeWidth={3}
                                  />
                                ) : (
                                  <XIcon className="size-3" strokeWidth={3} />
                                )}
                              </span>
                              <div className="flex flex-1 flex-col gap-1">
                                <MarkdownRenderer
                                  className="prose-p:my-0 min-w-0 text-xs! leading-snug! text-inherit!"
                                  enabled={
                                    question.is_markdown_enabled !== false
                                  }
                                >
                                  {answer.text}
                                </MarkdownRenderer>
                                <ImageLoad
                                  url={answer.image}
                                  alt={answer.text}
                                  width={answer.image_width}
                                  height={answer.image_height}
                                  className="max-h-20 rounded border object-contain"
                                />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  ))}
                </ol>
              </div>
            </ScrollArea>
          </div>
          <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-between">
            <div className="grid grid-cols-3 gap-2 sm:flex">
              <DialogClose
                render={<Button variant="outline">Zamknij</Button>}
              ></DialogClose>
              <Button variant="outline" onClick={handleShare}>
                Udostępnij
              </Button>
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                nativeButton={false}
                render={(props) => (
                  <Link {...props} href={`/edit-quiz/${id}`}>
                    Edytuj
                  </Link>
                )}
              ></Button>
            </div>
            <Button
              className="w-full sm:w-auto"
              nativeButton={false}
              render={(props) => (
                <Link {...props} href={`/quiz/${id}`}>
                  Otwórz
                </Link>
              )}
            ></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ShareQuizDialog
        open={showShareDialog}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setShowShareDialog(false);
          }
        }}
        quiz={quiz}
      />
    </>
  );
}
