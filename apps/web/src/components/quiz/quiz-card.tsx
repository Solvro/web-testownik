"use client";

import { useDraggable } from "@dnd-kit/react";
import { AccessLevel } from "@testownik/core/quiz/types";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  DownloadIcon,
  EllipsisVerticalIcon,
  FileArchiveIcon,
  FileXIcon,
  FolderInputIcon,
  GlobeIcon,
  Link2Icon,
  LockIcon,
  NotepadTextIcon,
  PencilIcon,
  SearchIcon,
  ShareIcon,
  TrashIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { ViewTransition, use, useState } from "react";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import {
  LibraryScopeContext,
  getLibraryQuizStatus,
  isCardClick,
} from "./library-quiz";
import type { LibraryQuiz } from "./library-quiz";

const dateFormat = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium" });

const VISIBILITY_LABELS: Record<
  AccessLevel,
  { icon: ReactNode; label: string }
> = {
  [AccessLevel.PRIVATE]: { icon: <LockIcon />, label: "Prywatne" },
  [AccessLevel.SHARED]: { icon: <Link2Icon />, label: "Udostępnione" },
  [AccessLevel.UNLISTED]: { icon: <LockIcon />, label: "Prywatne" },
  [AccessLevel.PUBLIC]: { icon: <GlobeIcon />, label: "Publiczne" },
};

function QuizCardSubtitle({ quiz }: { quiz: LibraryQuiz }) {
  const status = getLibraryQuizStatus(quiz);
  const statusDate =
    status === "deleted"
      ? quiz.deleted_at
      : status === "archived"
        ? quiz.archived_at
        : null;
  if (statusDate != null) {
    return (
      <CardDescription className="truncate">
        {dateFormat.format(new Date(statusDate))}
      </CardDescription>
    );
  }

  let content: { icon: ReactNode; label: string } | null = null;
  if (quiz.visibility !== undefined) {
    content = VISIBILITY_LABELS[quiz.visibility];
  }

  if (content === null) {
    return quiz.description == null || quiz.description === "" ? null : (
      <CardDescription className="truncate">{quiz.description}</CardDescription>
    );
  }

  return (
    <CardDescription className="flex gap-1 [&_svg]:size-5 [&_svg]:shrink-0">
      {content.icon}
      <span className="truncate">{content.label}</span>
    </CardDescription>
  );
}

export interface QuizCardProps extends ComponentProps<typeof Card> {
  quiz: LibraryQuiz;
  showEdit?: boolean;
  showShare?: boolean;
  showDownload?: boolean;
  showSearch?: boolean;
  showArchive?: boolean;
  showMove?: boolean;
  showRestore?: boolean;
  showDelete?: boolean;
  /** Trash quizzes cannot be opened, the API refuses them. */
  canOpen?: boolean;
  deleteLabel?: string;
  onEditPath?: (quiz: LibraryQuiz) => string;
  onOpenPath?: (quiz: LibraryQuiz) => string;
  onSearchPath?: (quiz: LibraryQuiz) => string;
  onShare?: (quiz: LibraryQuiz) => void;
  onDownload?: (quiz: LibraryQuiz) => void;
  onArchive?: (quiz: LibraryQuiz) => void;
  onMove?: (quiz: LibraryQuiz) => void;
  onRestore?: (quiz: LibraryQuiz) => void;
  onDelete?: (quiz: LibraryQuiz) => void;
  isDraggable?: boolean;
}

export function QuizCard({
  quiz,
  showEdit = false,
  showShare = false,
  showDownload = true,
  showSearch = false,
  showArchive = false,
  showMove = false,
  showRestore = false,
  showDelete = false,
  canOpen = true,
  deleteLabel = "Usuń quiz",
  onEditPath = (q) => `/edit-quiz/${q.id}`,
  onOpenPath = (q) => `/quiz/${q.id}`,
  onSearchPath = (q) => `/search-in-quiz/${q.id}`,
  onShare,
  onDownload,
  onArchive,
  onMove,
  onRestore,
  onDelete,
  isDraggable = false,
  className,
  ...props
}: QuizCardProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const scope = use(LibraryScopeContext);
  const status = getLibraryQuizStatus(quiz);

  const { ref, isDragging } = useDraggable({
    id: `quiz-${quiz.id}`,
    disabled: !isDraggable || isLoading,
    data: { type: "quiz", quizId: quiz.id },
  });

  const open = () => {
    if (!canOpen || isDragging || isLoading) {
      return;
    }
    setIsLoading(true);
    // Lets the card take the `quiz-open-` name before the page transition.
    setTimeout(() => {
      router.push(onOpenPath(quiz));
    }, 0);
  };

  const hasMenu =
    showEdit ||
    showShare ||
    showDownload ||
    showSearch ||
    showArchive ||
    showMove ||
    showRestore ||
    showDelete;

  const transitionName = isLoading
    ? `quiz-open-${quiz.id}`
    : `quiz-${scope}-${quiz.id}`;

  return (
    // Keyed by name: React only forgets a name when its ViewTransition
    // unmounts, so renaming one in place leaves the old name taken.
    <ViewTransition key={transitionName} name={transitionName}>
      <div
        ref={ref}
        className={cn(
          "h-full w-full",
          (isDragging || isLoading) && "opacity-50",
        )}
      >
        <Card
          variant="gradient"
          role={canOpen ? "link" : undefined}
          tabIndex={canOpen ? 0 : undefined}
          aria-label={canOpen ? `Otwórz quiz ${quiz.title}` : undefined}
          className={cn(
            "relative flex h-full flex-row justify-between gap-0 px-6 py-5 transition-all select-none",
            canOpen && "cursor-pointer",
            isLoading
              ? "pointer-events-none"
              : canOpen &&
                  "hover:ring-ring focus-visible:ring-ring hover:ring-2 focus-visible:ring-2 focus-visible:outline-none",
            className,
          )}
          onClick={(event) => {
            if (isCardClick(event)) {
              open();
            }
          }}
          onKeyDown={(event) => {
            if (event.target === event.currentTarget && event.key === "Enter") {
              open();
            }
          }}
          {...props}
        >
          {isLoading ? (
            <>
              <div className="pointer-events-none absolute inset-0 z-20">
                <svg className="absolute inset-0 h-full w-full rounded-xl">
                  <rect
                    x="1.5"
                    y="1.5"
                    width="calc(100% - 3px)"
                    height="calc(100% - 3px)"
                    rx="12"
                    pathLength="100"
                    className="stroke-primary animate-card-loop fill-none stroke-[3px] [stroke-dasharray:30_70]"
                  />
                </svg>
              </div>
              <div className="bg-background/20 pointer-events-none absolute inset-0 z-10 rounded-xl backdrop-blur-[0.5px]" />
            </>
          ) : null}

          <div className="flex min-w-0 flex-1 gap-2">
            <div className="bg-accent flex aspect-square size-14 shrink-0 items-center justify-center rounded-lg">
              {status === "archived" ? (
                <FileArchiveIcon className="text-muted-foreground size-9" />
              ) : status === "deleted" ? (
                <FileXIcon className="text-muted-foreground size-9" />
              ) : (
                <NotepadTextIcon className="text-muted-foreground size-9" />
              )}
            </div>
            <CardHeader className="flex min-w-0 flex-1 flex-col justify-center gap-0! p-0">
              <CardTitle className="w-full truncate">{quiz.title}</CardTitle>
              <QuizCardSubtitle quiz={quiz} />
            </CardHeader>
          </div>

          {hasMenu ? (
            <div className="flex items-center" data-card-menu>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="Więcej opcji"
                  className="data-popup-open:bg-ring flex h-10 cursor-pointer items-center rounded-md"
                >
                  <EllipsisVerticalIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-full">
                  {showEdit ? (
                    <DropdownMenuItem
                      render={
                        <Link href={onEditPath(quiz)}>
                          <PencilIcon />
                          Edytuj quiz
                        </Link>
                      }
                    ></DropdownMenuItem>
                  ) : null}
                  {showShare ? (
                    <DropdownMenuItem onClick={() => onShare?.(quiz)}>
                      <ShareIcon />
                      Udostępnij
                    </DropdownMenuItem>
                  ) : null}
                  {showDownload ? (
                    <DropdownMenuItem onClick={() => onDownload?.(quiz)}>
                      <DownloadIcon />
                      Pobierz
                    </DropdownMenuItem>
                  ) : null}
                  {showMove ? (
                    <DropdownMenuItem onClick={() => onMove?.(quiz)}>
                      <FolderInputIcon />
                      Przenieś do…
                    </DropdownMenuItem>
                  ) : null}
                  {showArchive ? (
                    <DropdownMenuItem onClick={() => onArchive?.(quiz)}>
                      <ArchiveIcon />
                      Archiwizuj
                    </DropdownMenuItem>
                  ) : null}
                  {showRestore ? (
                    <DropdownMenuItem onClick={() => onRestore?.(quiz)}>
                      <ArchiveRestoreIcon />
                      Przywróć
                    </DropdownMenuItem>
                  ) : null}
                  {showSearch ? (
                    <DropdownMenuItem
                      render={
                        <Link href={onSearchPath(quiz)}>
                          <SearchIcon />
                          Szukaj w quizie
                        </Link>
                      }
                    ></DropdownMenuItem>
                  ) : null}
                  {showDelete ? (
                    <DropdownMenuItem onClick={() => onDelete?.(quiz)}>
                      <TrashIcon />
                      {deleteLabel}
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null}
        </Card>
      </div>
    </ViewTransition>
  );
}
