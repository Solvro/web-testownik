import { useCallback, useState } from "react";

import { CommentsSection } from "@/components/quiz/comments-section";
import {
  hasRelevantComments,
  useQuizComments,
} from "@/components/quiz/hooks/use-quiz-comments";

interface CommentsContainerProps {
  quizId: string;
  questionId?: string;
  enabled: boolean;
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}

export function CommentsContainer({
  quizId,
  questionId,
  enabled,
  isOpen,
  onOpenChange,
}: CommentsContainerProps) {
  const [manualToggle, setManualToggle] = useState<{
    questionId: string | undefined;
    isOpen: boolean;
  } | null>(null);

  const { comments, loading, refreshComments } = useQuizComments(
    quizId,
    enabled,
  );

  const activeOverride =
    manualToggle?.questionId === questionId ? manualToggle : undefined;

  const autoOpen = hasRelevantComments(comments, questionId);
  const resolvedOpen = activeOverride?.isOpen ?? isOpen ?? autoOpen;

  const handleCommentsChange = useCallback(async () => {
    const updated = await refreshComments();
    const shouldBeOpen = hasRelevantComments(updated, questionId);
    setManualToggle({
      questionId,
      isOpen: shouldBeOpen,
    });
    onOpenChange?.(shouldBeOpen);
  }, [refreshComments, questionId, onOpenChange]);

  if (!enabled) {
    return null;
  }

  return (
    <CommentsSection
      key={questionId ?? "quiz-level"}
      quizId={quizId}
      questionId={questionId}
      isOpen={resolvedOpen}
      comments={comments}
      loading={loading}
      onCommentsChange={handleCommentsChange}
    />
  );
}
