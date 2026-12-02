import { SendIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getQuizService } from "@/services";
import type { CommentItem } from "@/services/types";

interface CommentsSectionProps {
  quizId: string;
  questionId?: string;
  isOpen: boolean;
  comments: CommentItem[];
  loading: boolean;
  onCommentsChange: () => Promise<void>;
}

export function CommentsSection({
  quizId,
  questionId,
  isOpen,
  comments,
  loading,
  onCommentsChange,
}: CommentsSectionProps) {
  const [activeTab, setActiveTab] = useState<"question" | "quiz">(
    questionId === undefined ? "quiz" : "question",
  );
  const [newContent, setNewContent] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const effectiveScope = questionId === undefined ? "quiz" : activeTab;
  const targetQuestionId =
    effectiveScope === "question" ? questionId : undefined;

  const quizComments = comments.filter((comment) => comment.question == null);
  const questionComments =
    questionId === undefined
      ? []
      : comments.filter((comment) => comment.question === questionId);

  const visibleComments =
    effectiveScope === "quiz" ? quizComments : questionComments;

  const handlePostComment = async () => {
    if (!newContent.trim()) {
      toast.error("Treść komentarza nie może być pusta.");
      return;
    }
    setIsSubmitting(true);
    try {
      await getQuizService().createComment({
        quiz: quizId,
        question: targetQuestionId,
        content: newContent.trim(),
      });
      setNewContent("");
      toast.success("Komentarz został dodany.");
      await onCommentsChange();
    } catch (error) {
      console.error("Error posting comment:", error);
      toast.error("Wystąpił błąd podczas dodawania komentarza.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await getQuizService().deleteComment(commentId);
      toast.success("Komentarz został usunięty.");
      await onCommentsChange();
    } catch (error) {
      console.error("Error deleting comment:", error);
      toast.error("Wystąpił błąd podczas usuwania komentarza.");
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <Card className="mt-4">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">
          {effectiveScope === "quiz"
            ? "Komentarze do quizu"
            : "Dyskusja do pytania"}
        </CardTitle>
        {questionId !== undefined && (
          <div className="bg-muted flex gap-1 rounded-lg p-1">
            <Button
              type="button"
              variant={effectiveScope === "question" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => {
                setActiveTab("question");
              }}
            >
              Pytanie
            </Button>
            <Button
              type="button"
              variant={effectiveScope === "quiz" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => {
                setActiveTab("quiz");
              }}
            >
              Quiz
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
          {loading ? (
            <p className="text-muted-foreground py-4 text-center text-sm">
              Ładowanie komentarzy...
            </p>
          ) : visibleComments.length === 0 ? (
            <p className="text-muted-foreground py-4 text-center text-sm">
              Brak komentarzy.
            </p>
          ) : (
            visibleComments.map((comment) => (
              <div
                key={comment.id}
                className="bg-muted/30 rounded-lg border p-3 text-sm"
              >
                <div className="text-muted-foreground mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium">
                    {comment.author?.email ?? "Użytkownik"}
                  </span>
                  <div className="flex items-center gap-2">
                    <span>
                      {new Date(comment.created_at).toLocaleDateString()}
                    </span>
                    {!comment.is_deleted && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive h-6 w-6"
                        onClick={() => {
                          void handleDeleteComment(comment.id);
                        }}
                        aria-label="Usuń komentarz"
                      >
                        <Trash2Icon className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                <p className="whitespace-pre-wrap">
                  {comment.is_deleted ? (
                    <span className="text-muted-foreground italic">
                      Komentarz został usunięty.
                    </span>
                  ) : (
                    comment.content
                  )}
                </p>
              </div>
            ))
          )}
        </div>
        <div className="space-y-2 border-t pt-3">
          <Label htmlFor="inline-comment-textarea" className="text-xs">
            Napisz komentarz
          </Label>
          <div className="flex gap-2">
            <Textarea
              id="inline-comment-textarea"
              rows={2}
              value={newContent}
              onChange={(event_) => {
                setNewContent(event_.target.value);
              }}
              onKeyDown={(event_) => {
                event_.stopPropagation();
                if (
                  event_.key === "Enter" &&
                  !event_.shiftKey &&
                  !event_.nativeEvent.isComposing
                ) {
                  event_.preventDefault();
                  if (!isSubmitting && newContent.trim()) {
                    void handlePostComment();
                  }
                }
              }}
              placeholder={
                effectiveScope === "quiz"
                  ? "Podziel się opinią o quizie..."
                  : "Skomentuj to pytanie..."
              }
            />
            <Button
              type="button"
              onClick={() => {
                void handlePostComment();
              }}
              disabled={isSubmitting || !newContent.trim()}
            >
              {isSubmitting ? "..." : <SendIcon className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
