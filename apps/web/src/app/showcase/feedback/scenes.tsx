"use client";

import type { Group, User, UserData } from "@testownik/core/user/types";
import { useState } from "react";
import { toast } from "sonner";

import { PREVIEW_QUIZ } from "@/app/(landing)/preview/preview-fixtures";
import {
  PREVIEW_COURSE_VIEWS,
  PREVIEW_GRADE_SUMMARY,
} from "@/app/(landing)/preview/preview-grades";
import { GradesList } from "@/app/grades/components/grades-list";
import { SummaryStats } from "@/app/grades/components/summary-stats";
import { ProfileDetails } from "@/components/profile/profile-details";
import { QuestionCard } from "@/components/quiz/question-card";
import { AccessList } from "@/components/quiz/share-quiz-dialog/access-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

import { SAMPLE_PERSON } from "./situations";

const SAMPLE_USER_DATA: UserData = {
  id: SAMPLE_PERSON.id,
  full_name: SAMPLE_PERSON.name,
  first_name: "Ada",
  last_name: "Przykładowa",
  email: SAMPLE_PERSON.email,
  student_number: "000000",
  photo: null,
  has_custom_photo: false,
  is_superuser: false,
  is_staff: false,
  hide_profile: false,
  account_type: "student",
  account_level: "basic",
};

const SAMPLE_USERS: (User & { allow_edit: boolean })[] = [
  { id: "1", full_name: "Jan Testowy", photo: "", allow_edit: true },
  { id: "2", full_name: "Ewa Przykład", photo: "", allow_edit: false },
];

const SAMPLE_GROUPS: (Group & { allow_edit: boolean })[] = [
  {
    id: "3",
    name: "Grupa przykładowa 1",
    photo: "",
    allow_edit: false,
  } as Group & { allow_edit: boolean },
];

const noop = () => {
  // The samples cannot be changed.
};

function QuizScene() {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [isChecked, setIsChecked] = useState(false);

  return (
    <QuestionCard
      quizId="feedback-playground"
      question={PREVIEW_QUIZ.questions[index % PREVIEW_QUIZ.questions.length]}
      selectedAnswers={selected}
      setSelectedAnswers={setSelected}
      answers={[]}
      questionChecked={isChecked}
      nextAction={() => {
        if (isChecked) {
          setIndex(index + 1);
          setSelected([]);
        }
        setIsChecked(!isChecked);
      }}
      isQuizFinished={false}
      togglePreviousQuestion={noop}
      canGoBack={false}
      isHistoryQuestion={false}
    />
  );
}

function PeopleScene() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Dostęp mają</CardTitle>
      </CardHeader>
      <CardContent>
        <AccessList
          quizMetadata={PREVIEW_QUIZ}
          usersWithAccess={SAMPLE_USERS}
          groupsWithAccess={SAMPLE_GROUPS}
          isCreatorAnonymous={false}
          setIsCreatorAnonymous={noop}
          handleRemoveUserAccess={noop}
          handleRemoveGroupAccess={noop}
          handleToggleUserEdit={noop}
          handleToggleGroupEdit={noop}
        />
      </CardContent>
    </Card>
  );
}

function GradesScene() {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  return (
    <div className="space-y-4">
      <SummaryStats {...PREVIEW_GRADE_SUMMARY} />
      <GradesList
        courses={PREVIEW_COURSE_VIEWS}
        expanded={expanded}
        onToggle={(id, isOpen) => {
          setExpanded((previous) => ({ ...previous, [id]: isOpen }));
        }}
      />
    </div>
  );
}

function FieldsScene() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pola formularza</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="playground-email">Adres e-mail</Label>
          <Input
            id="playground-email"
            type="email"
            defaultValue={SAMPLE_PERSON.email}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="playground-answer">Odpowiedź otwarta</Label>
          <Textarea
            id="playground-answer"
            defaultValue="Moja odpowiedź, której nie widać na zdjęciu."
          />
        </div>
        <p className="text-sm">
          W zwykłym tekście zakryte są też adres jan.testowy@example.com i numer
          123456, a data 24.12.2026 zostaje.
        </p>
      </CardContent>
    </Card>
  );
}

function LongScene() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {Array.from({ length: 24 }, (_, index) => (
        <Card key={index}>
          <CardHeader>
            <CardTitle>Quiz {index + 1}</CardTitle>
          </CardHeader>
          <CardContent className="flex justify-end">
            <Button size="sm">Otwórz</Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

const SCENES = [
  { value: "quiz", label: "Quiz", Scene: QuizScene },
  { value: "people", label: "Osoby i grupy", Scene: PeopleScene },
  {
    value: "profile",
    label: "Profil",
    Scene: () => <ProfileDetails userData={SAMPLE_USER_DATA} loading={false} />,
  },
  { value: "grades", label: "Oceny", Scene: GradesScene },
  { value: "fields", label: "Pola", Scene: FieldsScene },
  { value: "long", label: "Długa strona", Scene: LongScene },
];

export function PlaygroundScenes() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <section className="min-w-0 space-y-4" aria-label="Przykładowe ekrany">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => {
            setIsDialogOpen(true);
          }}
        >
          Otwórz okno
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            toast.info("Powiadomienie nie chowa się pod przyciskiem.");
          }}
        >
          Pokaż powiadomienie
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            // Uncaught on purpose: it lands in the technical details.
            setTimeout(() => {
              throw new Error("Przykładowy błąd z playgroundu");
            });
          }}
        >
          Wywołaj błąd
        </Button>
      </div>
      <Tabs defaultValue="quiz">
        <TabsList className="h-auto! w-full flex-wrap justify-start">
          {SCENES.map(({ value, label }) => (
            <TabsTrigger key={value} value={value} className="flex-none">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {SCENES.map(({ value, Scene }) => (
          <TabsContent key={value} value={value}>
            <Scene />
          </TabsContent>
        ))}
      </Tabs>
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Okno aplikacji</DialogTitle>
            <DialogDescription>
              Zgłoszenie można wysłać także wtedy, gdy jest otwarte.
            </DialogDescription>
          </DialogHeader>
          <Input aria-label="Pole w oknie" placeholder="Wpisz coś..." />
        </DialogContent>
      </Dialog>
    </section>
  );
}
