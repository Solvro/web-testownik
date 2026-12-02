"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  findRootFolder,
  findSpecialFolder,
  isFolderWithin,
} from "@testownik/core/quiz/folders";
import { AccessLevel } from "@testownik/core/quiz/types";
import type {
  LibraryFolderItem,
  QuizBase,
  QuizMetadata,
  SharedQuiz,
} from "@testownik/core/quiz/types";
import {
  AlertCircleIcon,
  ArchiveIcon,
  FolderIcon,
  FolderXIcon,
  ImportIcon,
  LayersPlusIcon,
  LibraryIcon,
  Link2Icon,
  MessageCircleQuestionMarkIcon,
  MessageCircleXIcon,
  NotepadTextIcon,
  SettingsIcon,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { startTransition, useContext, useMemo, useState } from "react";
import { toast } from "sonner";

import { AppContext } from "@/app-context";
import { Loader } from "@/components/loader";
import { QuizEmptyLibrary } from "@/components/quiz/dashboard/quiz-empty-library";
import { QuizFilterNotFound } from "@/components/quiz/dashboard/quiz-filter-not-found";
import { FolderBreadcrumb } from "@/components/quiz/folder-breadcrumb";
import { FolderCard } from "@/components/quiz/folder-card";
import {
  getLibraryQuizStatus,
  toLibraryQuiz,
} from "@/components/quiz/library-quiz";
import type { LibraryQuiz } from "@/components/quiz/library-quiz";
import {
  DEFAULT_LIBRARY_SORT_KEY,
  sortLibraryFolders,
  sortLibraryQuizzes,
} from "@/components/quiz/library-sort";
import type { LibrarySortKey } from "@/components/quiz/library-sort";
import { QuizCard } from "@/components/quiz/quiz-card";
import {
  LibraryDragDrop,
  QuizLibraryGrid,
} from "@/components/quiz/quiz-library";
import { QuizSort } from "@/components/quiz/quiz-sort";
import { ShareQuizDialog } from "@/components/quiz/share-quiz-dialog/share-quiz-dialog";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLibrary, useUserFolders } from "@/hooks/use-folders";
import { useLibraryActions } from "@/hooks/use-library-actions";
import { useSharedQuizzes, useUserQuizzes } from "@/hooks/use-quizzes";
import { PermissionAction } from "@/lib/auth/permissions";
import { prepareQuizForDownload } from "@/lib/quiz-download";
import { getQuizService } from "@/services";

import { ConfirmDialog, FolderNameDialog, MoveDialog } from "./library-dialogs";
import { RecentQuizzesDialog } from "./recent-quizzes-dialog";

const TABS = [
  "all",
  "library",
  "public",
  "shared",
  "archive",
  "trash",
] as const;
type TabKey = (typeof TABS)[number];

const isTabKey = (value: unknown): value is TabKey =>
  typeof value === "string" && (TABS as readonly string[]).includes(value);

const uniqueById = (quizzes: LibraryQuiz[]) =>
  quizzes.filter(
    (quiz, index) =>
      quizzes.findIndex((other) => other.id === quiz.id) === index,
  );

type DialogState =
  | { type: null }
  | { type: "share"; quiz: QuizBase }
  | { type: "delete-quiz"; quiz: LibraryQuiz; permanently: boolean }
  | { type: "move-quiz"; quiz: LibraryQuiz }
  | { type: "create-folder" }
  | { type: "rename-folder"; folderId: string; name: string }
  | { type: "move-folder"; folderId: string }
  | { type: "delete-folder"; folderId: string; name: string };

function EmptyTab({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderXIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function TabLoader() {
  return (
    <Card>
      <CardContent>
        <div className="space-y-2 pb-8 text-center">
          <p>Ładowanie quizów...</p>
          <Loader size={15} />
        </div>
      </CardContent>
    </Card>
  );
}

function TabError({ error }: { error: Error }) {
  return (
    <Alert variant="destructive">
      <AlertCircleIcon />
      <AlertTitle>{error.message}</AlertTitle>
    </Alert>
  );
}

interface QuizzesPageContentProps {
  userId?: string;
}

function QuizzesPageContent({ userId }: QuizzesPageContentProps) {
  const { checkPermission } = useContext(AppContext);
  const queryClient = useQueryClient();
  const searchParameters = useSearchParams();
  const actions = useLibraryActions();
  const canSearchInQuizzes = checkPermission(PermissionAction.SEARCH_IN_QUIZ);
  const canViewShared = checkPermission(PermissionAction.VIEW_SHARED_QUIZZES);

  const tabParameter = searchParameters.get("tab");
  const tab: TabKey = isTabKey(tabParameter) ? tabParameter : "all";
  const isFolderTab = tab === "all" || tab === "library";
  const openFolderId = searchParameters.get("folderId") ?? undefined;

  const [dialog, setDialog] = useState<DialogState>({ type: null });
  const closeDialog = () => {
    setDialog({ type: null });
  };
  const [sortKey, setSortKey] = useState<LibrarySortKey>(
    DEFAULT_LIBRARY_SORT_KEY,
  );
  const [searchValue, setSearchValue] = useState("");

  const userQuizzesQuery = useUserQuizzes();
  const foldersQuery = useUserFolders();
  const sharedQuery = useSharedQuizzes({ enabled: canViewShared });

  const folders = useMemo(() => foldersQuery.data ?? [], [foldersQuery.data]);
  const rootFolder = findRootFolder(folders);
  const archiveFolder = findSpecialFolder(folders, "archive");
  const trashFolder = findSpecialFolder(folders, "trash");
  const ownFolders = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder])),
    [folders],
  );
  const quizMetadata = useMemo(
    () =>
      new Map(
        (userQuizzesQuery.data ?? []).map((quiz) => [quiz.id, quiz] as const),
      ),
    [userQuizzesQuery.data],
  );

  const libraryQuery = useLibrary(openFolderId, { enabled: isFolderTab });
  const archiveQuery = useLibrary(archiveFolder?.id, {
    enabled:
      (tab === "archive" || tab === "all") && archiveFolder !== undefined,
  });
  const trashQuery = useLibrary(trashFolder?.id, {
    enabled: tab === "trash" && trashFolder !== undefined,
  });

  const currentFolderId =
    libraryQuery.data?.path.at(-1)?.id ?? openFolderId ?? rootFolder?.id;
  const ownsCurrentFolder =
    currentFolderId !== undefined && ownFolders.has(currentFolderId);
  const isInSubfolder = (libraryQuery.data?.path.length ?? 0) > 1;

  const searchRegex = useMemo(() => {
    const trimmed = searchValue.trim();
    return trimmed === ""
      ? null
      : new RegExp(
          trimmed.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`),
          "i",
        );
  }, [searchValue]);
  const isFilterActive = searchRegex !== null;
  const matches = (text: string) => searchRegex?.test(text) ?? true;

  const prepareQuizzes = (quizzes: LibraryQuiz[]) =>
    sortLibraryQuizzes(
      uniqueById(quizzes).filter((quiz) => matches(quiz.title)),
      sortKey,
    );

  const libraryFolders = sortLibraryFolders(
    (libraryQuery.data?.items ?? []).filter(
      (item): item is LibraryFolderItem =>
        item.type === "folder" &&
        item.id !== archiveFolder?.id &&
        item.id !== trashFolder?.id &&
        matches(item.name),
    ),
    sortKey,
  );
  const toQuizzes = (items: typeof libraryQuery.data) =>
    prepareQuizzes(
      (items?.items ?? []).flatMap((item) =>
        item.type === "quiz"
          ? [toLibraryQuiz(item, quizMetadata.get(item.id))]
          : [],
      ),
    );
  const libraryQuizzes = toQuizzes(libraryQuery.data);
  const archivedQuizzes = toQuizzes(archiveQuery.data);
  const deletedQuizzes = toQuizzes(trashQuery.data);
  // "Wszystkie" also lists the archive at the top level, as in the PR.
  const allQuizzes = isInSubfolder
    ? libraryQuizzes
    : sortLibraryQuizzes(
        uniqueById([...archivedQuizzes, ...libraryQuizzes]),
        sortKey,
      );
  // Searching a folder tab looks through the whole tab, not the open folder.
  const isTabSearch = isFolderTab && isFilterActive;
  const searchFolders = sortLibraryFolders(
    folders
      .filter(
        (folder) =>
          folder.folder_type === "regular" &&
          folder.parent !== null &&
          matches(folder.name),
      )
      .map(
        (folder): LibraryFolderItem => ({
          id: folder.id,
          name: folder.name,
          type: "folder",
          owner: { id: userId ?? "", full_name: "", photo: "" },
          can_edit: true,
          created_at: folder.created_at,
        }),
      ),
    sortKey,
  );
  const searchQuizzes = (key: "all" | "library") =>
    prepareQuizzes(
      uniqueById([
        ...(key === "all" ? archivedQuizzes : []),
        ...(userQuizzesQuery.data ?? []),
      ]),
    );

  const publicQuizzes = prepareQuizzes(
    (userQuizzesQuery.data ?? []).filter(
      (quiz) => quiz.visibility === AccessLevel.PUBLIC,
    ),
  );

  const sharedQuizzes = prepareQuizzes(
    (sharedQuery.data ?? [])
      .filter(
        (shared: SharedQuiz, index, all) =>
          index ===
            all.findIndex((other) => other.quiz.id === shared.quiz.id) &&
          shared.quiz.creator?.id !== userId,
      )
      .map((shared) => shared.quiz),
  );

  if (typeof document !== "undefined") {
    document.title = "Twoje quizy - Testownik Solvro";
  }

  const setUrl = (parameters: { tab?: TabKey; folderId?: string | null }) => {
    const next = new URLSearchParams();
    const nextTab = parameters.tab ?? tab;
    if (nextTab !== "all") {
      next.set("tab", nextTab);
    }
    const keepsFolders = nextTab === "all" || nextTab === "library";
    if (keepsFolders && parameters.folderId != null) {
      next.set("folderId", parameters.folderId);
    }
    const query = next.toString();
    // Shallow update: a router.push remounts the page per search params, and
    // the old tree's cards would clash with the new ones' transition names.
    window.history.pushState(
      null,
      "",
      query === "" ? "/quizzes" : `/quizzes?${query}`,
    );
  };

  const openFolder = (folderId: string | null) => {
    startTransition(() => {
      setSearchValue("");
      setUrl({ tab: isFolderTab ? tab : "all", folderId });
    });
  };

  const handleResetFilters = () => {
    startTransition(() => {
      setSortKey(DEFAULT_LIBRARY_SORT_KEY);
      setSearchValue("");
    });
  };

  const handleDownloadQuiz = async (quiz: LibraryQuiz) => {
    try {
      const fullQuiz = await getQuizService().getQuiz(quiz.id);
      const downloadableQuiz = await prepareQuizForDownload(fullQuiz);
      const url = window.URL.createObjectURL(
        new Blob([JSON.stringify(downloadableQuiz, null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${fullQuiz.title}.json`);
      document.body.append(link);
      link.click();
      link.remove();
    } catch {
      toast.error("Nie udało się pobrać quizu.");
    }
  };

  const handleShareQuiz = async (quiz: LibraryQuiz) => {
    try {
      const metadata =
        quizMetadata.get(quiz.id) ??
        (await getQuizService().getQuizMetadata(quiz.id));
      setDialog({ type: "share", quiz: metadata });
    } catch {
      toast.error("Nie udało się otworzyć udostępniania quizu.");
    }
  };

  const updateSharedQuiz = (quiz: QuizBase) => {
    queryClient.setQueryData(
      ["user-quizzes"],
      (old: QuizMetadata[] | undefined) =>
        old?.map((q) => (q.id === quiz.id ? { ...q, ...quiz } : q)) ?? [],
    );
  };

  const handleDropQuiz = (quizId: string, folderId: string) => {
    if (folderId === currentFolderId) {
      return;
    }
    void actions.moveQuiz(
      quizId,
      folderId === rootFolder?.id ? null : folderId,
    );
  };

  const handleDropFolder = (folderId: string, parentId: string) => {
    if (isFolderWithin(folders, parentId, folderId)) {
      toast.error(
        "Nie można przenieść folderu do niego samego ani do jego podfolderu.",
      );
      return;
    }
    if (ownFolders.get(folderId)?.parent === parentId) {
      return;
    }
    void actions.moveFolder(folderId, parentId);
  };

  const importHref =
    isInSubfolder && currentFolderId !== undefined
      ? `/import-quiz?folderId=${currentFolderId}`
      : "/import-quiz";

  const tabs: Record<
    TabKey,
    { label: string; description?: string; icon: ReactNode }
  > = {
    all: {
      label: "Wszystkie",
      icon: <SettingsIcon className="size-5" />,
    },
    library: {
      label: "Moja biblioteka",
      icon: <LibraryIcon className="size-5" />,
    },
    public: {
      label: "Publiczne",
      description: "Twoje publiczne quizy.",
      icon: <MessageCircleQuestionMarkIcon className="size-5" />,
    },
    shared: {
      label: "Udostępnione dla mnie",
      description: "Quizy udostępnione przez innych.",
      icon: <Link2Icon className="size-5" />,
    },
    archive: {
      label: "Archiwum",
      description: "Zarchiwizowane quizy",
      icon: <ArchiveIcon className="size-5" />,
    },
    trash: {
      label: "Ostatnio usunięte",
      description: "Usunięte quizy znikają na stałe po 30 dniach.",
      icon: <MessageCircleXIcon className="size-5" />,
    },
  };
  const visibleTabs = TABS.filter((key) => key !== "shared" || canViewShared);

  const filterEmptyState = (fallback: React.JSX.Element): React.JSX.Element =>
    isFilterActive ? (
      <QuizFilterNotFound handleResetFilters={handleResetFilters} />
    ) : (
      fallback
    );

  const renderArchivedQuiz = (quiz: LibraryQuiz): React.JSX.Element => (
    <QuizCard
      key={quiz.id}
      quiz={quiz}
      showSearch={canSearchInQuizzes}
      showRestore
      showDelete
      onDownload={handleDownloadQuiz}
      onRestore={(target) => void actions.unarchiveQuiz(target.id)}
      onDelete={(target) => {
        setDialog({ type: "delete-quiz", quiz: target, permanently: false });
      }}
    />
  );

  const renderOwnQuiz = (
    quiz: LibraryQuiz,
    { inFolder }: { inFolder: boolean },
  ): React.JSX.Element => {
    if (getLibraryQuizStatus(quiz) === "archived") {
      return renderArchivedQuiz(quiz);
    }
    const canManage = !inFolder || ownsCurrentFolder;
    return (
      <QuizCard
        key={quiz.id}
        quiz={quiz}
        isDraggable={inFolder ? ownsCurrentFolder : false}
        showEdit={quiz.can_edit === true}
        showShare={canManage}
        showSearch={canSearchInQuizzes}
        showMove={canManage}
        showArchive={canManage}
        showDelete={canManage}
        onShare={handleShareQuiz}
        onDownload={handleDownloadQuiz}
        onMove={(target) => {
          setDialog({ type: "move-quiz", quiz: target });
        }}
        onArchive={(target) => void actions.archiveQuiz(target.id)}
        onDelete={(target) => {
          setDialog({ type: "delete-quiz", quiz: target, permanently: false });
        }}
      />
    );
  };

  const renderFolderCard = (
    item: LibraryFolderItem,
    { isDraggable }: { isDraggable: boolean },
  ): React.JSX.Element => (
    <FolderCard
      item={item}
      folder={ownFolders.get(item.id)}
      isDraggable={isDraggable}
      onOpen={openFolder}
      onRename={(folderId) => {
        setDialog({ type: "rename-folder", folderId, name: item.name });
      }}
      onMove={(folderId) => {
        setDialog({ type: "move-folder", folderId });
      }}
      onDelete={(folderId) => {
        setDialog({ type: "delete-folder", folderId, name: item.name });
      }}
    />
  );

  const renderTabSearch = (key: "all" | "library") => (
    <>
      <div className="mb-6">
        <FolderBreadcrumb
          path={[{ id: "search", name: "Wyniki wyszukiwania" }]}
          rootLabel={`Wyniki wyszukiwania w zakładce „${tabs[key].label}”`}
        />
      </div>
      <QuizLibraryGrid
        scope={`${key}-search`}
        folders={searchFolders}
        quizzes={searchQuizzes(key)}
        renderFolder={(item) => renderFolderCard(item, { isDraggable: false })}
        renderQuiz={(quiz) => renderOwnQuiz(quiz, { inFolder: false })}
        emptyState={
          <QuizFilterNotFound handleResetFilters={handleResetFilters} />
        }
      />
    </>
  );

  const renderFolderTab = (key: "all" | "library") => {
    const isLoading =
      libraryQuery.isLoading ||
      foldersQuery.isLoading ||
      (key === "all" && archiveQuery.isLoading) ||
      (isTabSearch && userQuizzesQuery.isLoading);
    if (isLoading) {
      return <TabLoader />;
    }
    const error =
      libraryQuery.error ??
      (key === "all" ? archiveQuery.error : null) ??
      (isTabSearch ? userQuizzesQuery.error : null);
    if (error != null) {
      return <TabError error={error} />;
    }
    if (isTabSearch) {
      return renderTabSearch(key);
    }
    return (
      <LibraryDragDrop
        onMoveQuiz={handleDropQuiz}
        onMoveFolder={handleDropFolder}
      >
        <div className="mb-6">
          <FolderBreadcrumb
            path={libraryQuery.data?.path ?? []}
            rootLabel={tabs[key].label}
            onNavigate={openFolder}
            isDroppable={ownsCurrentFolder}
          />
        </div>
        <QuizLibraryGrid
          scope={key}
          folders={libraryFolders}
          quizzes={key === "all" ? allQuizzes : libraryQuizzes}
          renderFolder={(item) =>
            renderFolderCard(item, { isDraggable: ownsCurrentFolder })
          }
          renderQuiz={(quiz) => renderOwnQuiz(quiz, { inFolder: true })}
          emptyState={filterEmptyState(
            isInSubfolder ? (
              <EmptyTab
                title="Ten folder jest pusty"
                description="Przeciągnij tu quiz albo utwórz nowy."
              />
            ) : (
              <QuizEmptyLibrary />
            ),
          )}
        />
      </LibraryDragDrop>
    );
  };

  const renderPublicTab = () => {
    if (userQuizzesQuery.isLoading) {
      return <TabLoader />;
    }
    if (userQuizzesQuery.error != null) {
      return <TabError error={userQuizzesQuery.error} />;
    }
    return (
      <QuizLibraryGrid
        scope="public"
        quizzes={publicQuizzes}
        renderQuiz={(quiz) => renderOwnQuiz(quiz, { inFolder: false })}
        emptyState={filterEmptyState(
          <EmptyTab
            title="Brak publicznych quizów"
            description="Żaden z Twoich quizów nie jest publiczny."
          />,
        )}
      />
    );
  };

  const renderSharedTab = () => {
    if (sharedQuery.isLoading) {
      return <TabLoader />;
    }
    if (sharedQuery.error != null) {
      return <TabError error={sharedQuery.error} />;
    }
    return (
      <QuizLibraryGrid
        scope="shared"
        quizzes={sharedQuizzes}
        renderQuiz={(quiz) => (
          <QuizCard
            key={quiz.id}
            quiz={quiz}
            showEdit={quiz.can_edit === true}
            showSearch={canSearchInQuizzes}
            onDownload={handleDownloadQuiz}
          />
        )}
        emptyState={filterEmptyState(
          <EmptyTab
            title="Brak udostępnionych quizów"
            description="Nikt nie udostępnił Ci jeszcze żadnego quizu."
          />,
        )}
      />
    );
  };

  const renderArchiveTab = () => {
    if (archiveQuery.isLoading || foldersQuery.isLoading) {
      return <TabLoader />;
    }
    if (archiveQuery.error != null) {
      return <TabError error={archiveQuery.error} />;
    }
    return (
      <QuizLibraryGrid
        scope="archive"
        quizzes={archivedQuizzes}
        renderQuiz={renderArchivedQuiz}
        emptyState={filterEmptyState(
          <EmptyTab
            title="Archiwum jest puste"
            description="Nie masz żadnych zarchiwizowanych quizów."
          />,
        )}
      />
    );
  };

  const renderTrashTab = () => {
    if (trashQuery.isLoading || foldersQuery.isLoading) {
      return <TabLoader />;
    }
    if (trashQuery.error != null) {
      return <TabError error={trashQuery.error} />;
    }
    return (
      <QuizLibraryGrid
        scope="trash"
        quizzes={deletedQuizzes}
        renderQuiz={(quiz) => (
          <QuizCard
            key={quiz.id}
            quiz={quiz}
            canOpen={false}
            showDownload={false}
            showRestore
            showDelete
            deleteLabel="Usuń na zawsze"
            onRestore={(target) => void actions.restoreQuiz(target.id)}
            onDelete={(target) => {
              setDialog({
                type: "delete-quiz",
                quiz: target,
                permanently: true,
              });
            }}
          />
        )}
        emptyState={filterEmptyState(
          <EmptyTab
            title="Kosz jest pusty"
            description="Nie masz żadnych usuniętych quizów."
          />,
        )}
      />
    );
  };

  const renderTab: Record<TabKey, () => ReactNode> = {
    all: () => renderFolderTab("all"),
    library: () => renderFolderTab("library"),
    public: renderPublicTab,
    shared: renderSharedTab,
    archive: renderArchiveTab,
    trash: renderTrashTab,
  };

  if (foldersQuery.error != null) {
    return <TabError error={foldersQuery.error} />;
  }

  const folderParentId = (folderId: string) => {
    const parent = ownFolders.get(folderId)?.parent ?? null;
    return parent === rootFolder?.id ? null : parent;
  };

  return (
    <Tabs
      variant="quiz"
      orientation="vertical"
      value={tab}
      onValueChange={(value) => {
        if (isTabKey(value)) {
          startTransition(() => {
            setUrl({ tab: value, folderId: null });
          });
        }
      }}
    >
      <TabsList>
        {visibleTabs.map((key) => (
          <TabsTrigger key={key} value={key}>
            {tabs[key].icon}
            <span className="text-sm">{tabs[key].label}</span>
          </TabsTrigger>
        ))}
      </TabsList>

      {visibleTabs.map((key) => (
        <TabsContent key={key} value={key} className="min-w-0 flex-1">
          <div className="mb-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col justify-center">
              <h3 className="text-2xl font-semibold">{tabs[key].label}</h3>
              {tabs[key].description === undefined ? null : (
                <p className="text-muted-foreground text-sm">
                  {tabs[key].description}
                </p>
              )}
            </div>

            {(key === "all" || key === "library") && ownsCurrentFolder ? (
              <div className="grid grid-cols-2 gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button variant="outline" className="gap-2 px-5">
                        <LayersPlusIcon className="size-5" />
                        Stwórz
                      </Button>
                    }
                  ></DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem
                      render={
                        <Link href="/create-quiz">
                          <NotepadTextIcon />
                          Quiz
                        </Link>
                      }
                    ></DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setDialog({ type: "create-folder" });
                      }}
                    >
                      <FolderIcon />
                      Folder
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant="outline"
                  className="gap-2 px-5"
                  nativeButton={false}
                  render={(props) => (
                    <Link {...props} href={importHref}>
                      <ImportIcon className="size-5" />
                      Importuj
                    </Link>
                  )}
                ></Button>
              </div>
            ) : null}

            <div className="flex flex-1 items-center justify-end gap-2">
              <QuizSort
                sortKey={sortKey}
                onSortKeyChange={setSortKey}
                searchValue={searchValue}
                onSearchValueChange={setSearchValue}
                onResetFilters={handleResetFilters}
              />
              {key === "all" || key === "library" ? (
                <RecentQuizzesDialog userId={userId} />
              ) : null}
            </div>
          </div>

          {key === "all" || key === "library" ? null : (
            <div className="mb-6">
              <FolderBreadcrumb
                path={[{ id: key, name: tabs[key].label }]}
                rootLabel={tabs[key].label}
              />
            </div>
          )}
          {renderTab[key]()}
        </TabsContent>
      ))}

      <div className="p-5" />

      {dialog.type === "share" ? (
        <ShareQuizDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              closeDialog();
            }
          }}
          quiz={dialog.quiz}
          setQuiz={updateSharedQuiz}
        />
      ) : null}

      <ConfirmDialog
        open={dialog.type === "delete-quiz"}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title="Potwierdź usunięcie"
        description={
          dialog.type === "delete-quiz" && dialog.permanently
            ? `Quiz „${dialog.quiz.title}” zostanie trwale usunięty. Tej operacji nie można cofnąć, a inni użytkownicy stracą do niego dostęp.`
            : `Quiz „${dialog.type === "delete-quiz" ? dialog.quiz.title : ""}” trafi do kosza. Możesz go przywrócić przez 30 dni.`
        }
        confirmLabel={
          dialog.type === "delete-quiz" && dialog.permanently
            ? "Usuń na zawsze"
            : "Usuń"
        }
        onConfirm={async () => {
          if (dialog.type === "delete-quiz") {
            await actions.deleteQuiz(dialog.quiz.id, dialog.permanently);
          }
        }}
      />

      <ConfirmDialog
        open={dialog.type === "delete-folder"}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title="Potwierdź usunięcie"
        description={`Folder „${dialog.type === "delete-folder" ? dialog.name : ""}” zostanie usunięty razem z pustymi podfolderami. Tej operacji nie można cofnąć.`}
        confirmLabel="Usuń"
        onConfirm={async () => {
          if (dialog.type === "delete-folder") {
            await actions.deleteFolder(dialog.folderId, folders);
          }
        }}
      />

      <FolderNameDialog
        open={dialog.type === "create-folder"}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title="Stwórz nowy folder"
        submitLabel="Utwórz"
        initialName="Nowy folder"
        onSubmit={async (name) =>
          actions.createFolder(
            name,
            isInSubfolder ? (currentFolderId ?? null) : null,
          )
        }
      />

      <FolderNameDialog
        open={dialog.type === "rename-folder"}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title="Edytuj nazwę folderu"
        submitLabel="Zapisz"
        initialName={dialog.type === "rename-folder" ? dialog.name : ""}
        onSubmit={async (name) =>
          dialog.type === "rename-folder"
            ? actions.renameFolder(dialog.folderId, name)
            : false
        }
      />

      <MoveDialog
        open={dialog.type === "move-quiz"}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title="Przenieś quiz"
        description={
          dialog.type === "move-quiz" ? dialog.quiz.title : undefined
        }
        initialFolderId={isInSubfolder ? (currentFolderId ?? null) : null}
        onSubmit={async (folderId) =>
          dialog.type === "move-quiz"
            ? actions.moveQuiz(dialog.quiz.id, folderId)
            : false
        }
      />

      <MoveDialog
        open={dialog.type === "move-folder"}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title="Przenieś folder"
        initialFolderId={
          dialog.type === "move-folder" ? folderParentId(dialog.folderId) : null
        }
        excludeFolderId={
          dialog.type === "move-folder" ? dialog.folderId : undefined
        }
        onSubmit={async (parentId) => {
          const destination = parentId ?? rootFolder?.id;
          return dialog.type === "move-folder" && destination !== undefined
            ? actions.moveFolder(dialog.folderId, destination)
            : false;
        }}
      />
    </Tabs>
  );
}

export function QuizzesPageClient({ userId }: QuizzesPageContentProps) {
  return <QuizzesPageContent userId={userId} />;
}
