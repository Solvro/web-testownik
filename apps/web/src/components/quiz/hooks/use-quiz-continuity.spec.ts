import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useQuizContinuity } from "./use-quiz-continuity";

type Handler = (payload?: unknown) => void;

const { peers, FakePeer } = vi.hoisted(() => {
  const created: InstanceType<typeof Fake>[] = [];
  class Fake {
    destroyed = false;
    handlers = new Map<string, Handler[]>();

    constructor() {
      created.push(this);
    }

    on(event: string, handler: Handler) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    }

    emit(event: string, payload?: unknown) {
      for (const handler of this.handlers.get(event) ?? []) {
        handler(payload);
      }
    }

    destroy() {
      this.destroyed = true;
    }
  }
  return { peers: created, FakePeer: Fake };
});

vi.mock("peerjs", () => ({ Peer: FakePeer }));

const renderContinuity = () =>
  renderHook(
    () =>
      useQuizContinuity({
        enabled: true,
        quizId: "quiz-1",
        userId: "user-1",
        getCurrentState: () => ({
          question: null,
          answers: [],
          startTime: 0,
          wrongAnswers: 0,
          correctAnswers: 0,
          selectedAnswers: [],
        }),
        onInitialSync: vi.fn(),
        onQuestionUpdate: vi.fn(),
        onAnswerChecked: vi.fn(),
        onResetProgress: vi.fn(),
      }),
    { wrapper: StrictMode },
  );

const livePeers = () => peers.filter((peer) => !peer.destroyed);

afterEach(() => {
  peers.length = 0;
});

describe("useQuizContinuity", () => {
  it("keeps a single peer when effects run twice, so a tab never joins itself", () => {
    renderContinuity();

    expect(peers.length).toBeGreaterThan(1);
    expect(livePeers()).toHaveLength(1);
  });

  it("ignores a late id error from a peer that was already replaced", () => {
    renderContinuity();
    const countBefore = peers.length;

    act(() => {
      peers[0].emit("error", { type: "unavailable-id" });
    });

    expect(peers).toHaveLength(countBefore);
  });

  it("destroys a peer that is still connecting on unmount", () => {
    const { unmount } = renderContinuity();
    unmount();

    expect(livePeers()).toHaveLength(0);
  });
});
