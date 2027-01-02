import formbricks from "@formbricks/js";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  deriveSettings,
  getAnswerCounts,
  getMasteredCount,
  isQuizComplete,
  pickNextQuestion,
  resolveCurrentQuestion,
} from "@testownik/core/quiz/session";
import type {
  AnswerRecord,
  Question,
  QuizSession,
  QuizWithUserProgress,
} from "@testownik/core/quiz/types";
import { useEffect, useState } from "react";

import {
  INITIAL_CLIENT_STATE,
  quizDetailQueryKey,
} from "@/components/quiz/helpers/utils";
import { getQuizService } from "@/services";

import type { ClientState } from "./types";

function invalidateQuizListQueries(queryClient: QueryClient) {
  void Promise.all([
    queryClient.invalidateQueries({ queryKey: ["user-quizzes"] }),
    queryClient.invalidateQueries({ queryKey: ["shared-quizzes"] }),
    queryClient.invalidateQueries({ queryKey: ["last-used-quizzes"] }),
  ]);
}

export function useActiveQuiz(quizId: string) {
  const queryClient = useQueryClient();

  const invalidateQuizLists = () => {
    invalidateQuizListQueries(queryClient);
  };

  useEffect(() => {
    invalidateQuizListQueries(queryClient);
  }, [quizId, queryClient]);

  const { data: quiz } = useSuspenseQuery<QuizWithUserProgress>({
    queryKey: quizDetailQueryKey(quizId),
    queryFn: async () => getQuizService().getQuizWithProgress(quizId),
    retry: 1,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const userSettings = deriveSettings(quiz.user_settings);
  const answers = quiz.current_session?.answers ?? [];

  const [client, setClient] = useState<ClientState>(INITIAL_CLIENT_STATE);

  const currentQuestion = resolveCurrentQuestion(
    quiz,
    userSettings,
    client.questionChecked,
  );
  const isQuizFinished =
    currentQuestion === null &&
    isQuizComplete(quiz.questions, answers, userSettings);
  const answerCounts = getAnswerCounts(answers);
  const mastered = getMasteredCount(quiz.questions, answers, userSettings);

  const updateServerCache = (
    updater: (quiz: QuizWithUserProgress) => QuizWithUserProgress,
  ) => {
    queryClient.setQueryData<QuizWithUserProgress>(
      quizDetailQueryKey(quizId),
      (old) => {
        if (old == null) {
          return old;
        }
        return updater(old);
      },
    );
  };

  const setSelectedAnswers = (selected: string[]) => {
    setClient((previous) => ({ ...previous, selectedAnswers: selected }));
  };

  const recordAnswer = (
    answer: AnswerRecord,
    studyTime: number,
    nextQuestionOverride?: Question | null,
  ): { nextQuestion: Question | null; duplicate: boolean } => {
    // A record delivered twice, such as a replayed peer message, is kept once
    // and changes nothing. The cache is read directly: the rendered answers
    // can lag behind a record stored a moment ago.
    const cached = queryClient.getQueryData<QuizWithUserProgress>(
      quizDetailQueryKey(quizId),
    );
    if (
      cached?.current_session?.answers.some(
        (existing) => existing.id === answer.id,
      ) === true
    ) {
      return { nextQuestion: null, duplicate: true };
    }
    const updatedAnswers = [answer, ...answers];
    const next =
      nextQuestionOverride ??
      pickNextQuestion({
        questions: quiz.questions,
        answers: updatedAnswers,
        settings: userSettings,
        currentQuestionId: currentQuestion?.id,
      });

    updateServerCache((previous) => ({
      ...previous,
      current_session:
        previous.current_session == null
          ? previous.current_session
          : {
              ...previous.current_session,
              study_time: studyTime,
              current_question:
                previous.current_session.current_question ??
                currentQuestion?.id ??
                null,
              answers: [answer, ...previous.current_session.answers],
            },
    }));

    setClient((previous) => ({
      ...previous,
      questionChecked: true,
      nextQuestionId: next?.id ?? null,
    }));

    return { nextQuestion: next, duplicate: false };
  };

  const advanceQuestion = (overrideNextQuestionId?: string | null) => {
    const nextId =
      overrideNextQuestionId === undefined
        ? client.nextQuestionId
        : overrideNextQuestionId;

    if (client.questionChecked || overrideNextQuestionId !== undefined) {
      updateServerCache((quizData) => ({
        ...quizData,
        current_session:
          quizData.current_session == null
            ? quizData.current_session
            : {
                ...quizData.current_session,
                current_question: nextId,
              },
      }));

      if (
        nextId === null &&
        isQuizComplete(quiz.questions, answers, userSettings)
      ) {
        void formbricks.track("quiz_finished");
      }
    }

    setClient(INITIAL_CLIENT_STATE);
  };

  const setCurrentQuestion = (question: Question | null) => {
    updateServerCache((previous) => ({
      ...previous,
      current_session:
        previous.current_session == null
          ? previous.current_session
          : {
              ...previous.current_session,
              current_question: question?.id ?? null,
            },
    }));
    setClient(INITIAL_CLIENT_STATE);
  };

  const applyLoadedProgress = (
    loadedAnswers: AnswerRecord[],
    question: Question | null,
  ) => {
    updateServerCache((previous) => ({
      ...previous,
      current_session:
        previous.current_session == null
          ? previous.current_session
          : {
              ...previous.current_session,
              answers: loadedAnswers,
              current_question: question?.id ?? null,
            },
    }));
    setClient(INITIAL_CLIENT_STATE);
  };

  const resetProgress = (session: QuizSession) => {
    updateServerCache((previous) => ({
      ...previous,
      current_session: session,
    }));

    setClient(INITIAL_CLIENT_STATE);
  };

  const replaceCurrentQuestionAfterDeletion = (
    preferredNextId: string | null,
  ): Question | null => {
    let replacementQuestion: Question | null = null;

    updateServerCache((previous) => {
      if (previous.current_session == null) {
        return previous;
      }

      replacementQuestion =
        preferredNextId == null
          ? null
          : (previous.questions.find((q) => q.id === preferredNextId) ?? null);

      replacementQuestion ??= pickNextQuestion({
        questions: previous.questions,
        answers: previous.current_session.answers,
        settings: userSettings,
      });

      return {
        ...previous,
        current_session: {
          ...previous.current_session,
          current_question: replacementQuestion?.id ?? null,
        },
      };
    });

    setClient(INITIAL_CLIENT_STATE);
    return replacementQuestion;
  };

  return {
    quiz,
    userSettings,
    currentQuestion,
    isQuizFinished,
    answers,
    answerCounts,
    mastered,
    client,
    actions: {
      setSelectedAnswers,
      setCurrentQuestion,
      recordAnswer,
      advanceQuestion,
      applyLoadedProgress,
      resetProgress,
      replaceCurrentQuestionAfterDeletion,
      invalidateQuizLists,
    },
  };
}
