import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { getQuizService } from "@/services";
import type { CommentItem } from "@/services/types";

export function hasRelevantComments(
  comments: CommentItem[],
  questionId: string | undefined,
): boolean {
  return comments.some(
    (comment) =>
      !comment.is_deleted &&
      (questionId === undefined
        ? comment.question == null
        : comment.question === questionId),
  );
}

export function useQuizComments(quizId: string, enabled: boolean) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(false);

  const refreshComments = useCallback(async () => {
    if (!enabled) {
      return [];
    }
    setLoading(true);
    try {
      const data = await getQuizService().getComments(quizId);
      setComments(data);
      return data;
    } catch (error) {
      console.error("Error fetching comments:", error);
      toast.error("Wystąpił błąd podczas pobierania komentarzy.");
      return [];
    } finally {
      setLoading(false);
    }
  }, [quizId, enabled]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;

    const run = async () => {
      setLoading(true);
      try {
        const data = await getQuizService().getComments(quizId);
        if (!cancelled) {
          setComments(data);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Error fetching comments:", error);
          toast.error("Wystąpił błąd podczas pobierania komentarzy.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [quizId, enabled]);

  return {
    comments,
    loading,
    refreshComments,
  };
}
