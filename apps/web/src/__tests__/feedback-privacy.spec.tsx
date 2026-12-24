import { cleanup, render, screen } from "@testing-library/react";
import type { UIMessage } from "ai";
import type { ComponentProps, ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PREVIEW_QUIZ_METADATA } from "@/app/(landing)/preview/preview-fixtures";
import {
  PREVIEW_COURSE_VIEWS,
  PREVIEW_GRADE_SUMMARY,
} from "@/app/(landing)/preview/preview-grades";
import { GradesList } from "@/app/grades/components/grades-list";
import { SummaryStats } from "@/app/grades/components/summary-stats";
import { ChatMessage } from "@/components/ai/chat-message";
import { BannedScreen } from "@/components/banned-screen";
import { ProfileDetails } from "@/components/profile/profile-details";
import { AccessList } from "@/components/quiz/share-quiz-dialog/access-list";
import { StatsInfoCard } from "@/components/quiz/stats/stats-info-card";
import { Providers } from "@/test-utils/providers";

const PERSON = {
  id: "person-id",
  full_name: "Jan Testowy",
  first_name: "Jan",
  last_name: "Testowy",
  photo: "",
};

const CREATOR = { ...PERSON, id: "creator-id", full_name: "Ewa Przykład" };

function setup(ui: ReactElement) {
  render(<Providers>{ui}</Providers>);
}

function expectCovered(...texts: (string | RegExp)[]) {
  for (const text of texts) {
    const elements = screen.getAllByText(text);
    for (const element of elements) {
      expect(
        element.closest("[data-feedback-hide]"),
        `"${String(text)}" would show in a picture of the page`,
      ).not.toBeNull();
    }
  }
}

afterEach(cleanup);

describe("pictures of the page sent with feedback", () => {
  it("cover personal data in the profile", async () => {
    setup(
      <ProfileDetails
        loading={false}
        userData={{
          ...PERSON,
          email: "jan@example.com",
          student_number: "123456",
          photo: null,
          has_custom_photo: false,
          is_superuser: false,
          is_staff: false,
          hide_profile: false,
          account_type: "student",
          account_level: "basic",
        }}
      />,
    );
    // The initials wait for the photo first.
    await screen.findByText("JT");
    expectCovered("Jan Testowy", "JT", "123456", /person-id/, /jan@example/);
  });

  it("cover people and groups a quiz is shared with", () => {
    const props = {
      quizMetadata: { ...PREVIEW_QUIZ_METADATA, creator: CREATOR },
      usersWithAccess: [{ ...PERSON, allow_edit: false }],
      groupsWithAccess: [
        { id: "group-id", name: "Grupa W4", photo: "", allow_edit: false },
      ],
      isCreatorAnonymous: false,
      setIsCreatorAnonymous: vi.fn(),
      handleRemoveUserAccess: vi.fn(),
      handleRemoveGroupAccess: vi.fn(),
      handleToggleUserEdit: vi.fn(),
      handleToggleGroupEdit: vi.fn(),
    } as unknown as ComponentProps<typeof AccessList>;
    setup(<AccessList {...props} />);
    expectCovered("Ewa Przykład", "Jan Testowy", "Grupa W4");
  });

  it("cover the author in the quiz statistics, but not the dates", () => {
    setup(
      <StatsInfoCard
        quiz={{ ...PREVIEW_QUIZ_METADATA, creator: CREATOR }}
        lastActivityAt={null}
      />,
    );
    expectCovered("Ewa Przykład");
    expect(
      screen.getByText("Utworzono").closest("[data-feedback-hide]"),
    ).toBeNull();
  });

  it("cover grades, but not the names of courses", () => {
    setup(
      <>
        <SummaryStats {...PREVIEW_GRADE_SUMMARY} />
        <GradesList
          courses={PREVIEW_COURSE_VIEWS}
          expanded={{}}
          onToggle={vi.fn()}
        />
      </>,
    );
    expectCovered("4,0", "4,5", "5,0", /^4,\d{3}$/);
    expect(
      screen
        .getByText("Psychologia uczenia się")
        .closest("[data-feedback-hide]"),
    ).toBeNull();
  });

  it("cover what the user wrote to the AI chat", () => {
    const message: UIMessage = {
      id: "message",
      role: "user",
      parts: [{ type: "text", text: "Moja odpowiedź" }],
    };
    setup(
      <ChatMessage
        message={message}
        originQuestionId={null}
        running={false}
        lengthLimited={false}
        requestDisabled={false}
        requestDisabledLabel=""
        requestDisabledMessage=""
        sendMessage={vi.fn()}
        regenerate={vi.fn()}
        clearError={vi.fn()}
        status="ready"
      />,
    );
    expectCovered("Moja odpowiedź");
  });

  it("cover the reason of a ban", () => {
    setup(<BannedScreen reason="powód" />);
    expectCovered(/powód/);
  });
});
