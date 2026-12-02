"use client";

import { useDraggable, useDroppable } from "@dnd-kit/react";
import type { Folder, LibraryFolderItem } from "@testownik/core/quiz/types";
import {
  DotIcon,
  EllipsisVerticalIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  PencilIcon,
  TrashIcon,
} from "lucide-react";
import type { ComponentProps } from "react";

import { plural } from "@/components/quiz/editor/version-history";
import { isCardClick } from "@/components/quiz/library-quiz";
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

export interface FolderCardProps extends ComponentProps<typeof Card> {
  item: LibraryFolderItem;
  /** Only known for the user's own folders; gives the counts. */
  folder?: Folder;
  onOpen?: (folderId: string) => void;
  onRename?: (folderId: string) => void;
  onMove?: (folderId: string) => void;
  onDelete?: (folderId: string) => void;
  isDraggable?: boolean;
}

function FolderCounts({ folder }: { folder: Folder }) {
  const quizzes = folder.quizzes.length;
  const subfolders = folder.subfolders.length;
  return (
    <CardDescription className="flex items-center gap-0">
      {quizzes} {plural(quizzes, "quiz", "quizy", "quizów")}
      {subfolders > 0 ? (
        <>
          <DotIcon />
          {subfolders} {plural(subfolders, "folder", "foldery", "folderów")}
        </>
      ) : null}
    </CardDescription>
  );
}

export function FolderCard({
  item,
  folder,
  onOpen,
  onRename,
  onMove,
  onDelete,
  isDraggable = false,
  className,
  ...props
}: FolderCardProps) {
  const canManage = item.can_edit && folder !== undefined;

  const { ref: dragRef, isDragging } = useDraggable({
    id: `folder-${item.id}`,
    disabled: !isDraggable || !canManage,
    data: { type: "folder", folderId: item.id },
  });

  const { ref: dropRef, isDropTarget } = useDroppable({
    id: `folder-drop-${item.id}`,
    disabled: !isDraggable || !canManage,
    data: { type: "folder", folderId: item.id },
  });

  const isActiveDropZone = isDropTarget && !isDragging;

  return (
    <div
      ref={(element) => {
        dragRef(element);
        dropRef(element);
      }}
      className={cn(isDragging && "opacity-50 transition-opacity")}
    >
      <Card
        variant="gradient"
        role="link"
        tabIndex={0}
        aria-label={`Otwórz folder ${item.name}`}
        className={cn(
          "group hover:ring-ring focus-visible:ring-ring flex h-full cursor-pointer flex-row justify-between gap-0 px-6 py-5 select-none hover:ring-2 focus-visible:ring-2 focus-visible:outline-none",
          "transition-all duration-300 ease-out",
          isActiveDropZone &&
            "ring-primary bg-primary/10 border-primary scale-[1.02] shadow-xl ring-4",
          className,
        )}
        onClick={(event) => {
          if (isCardClick(event)) {
            onOpen?.(item.id);
          }
        }}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && event.key === "Enter") {
            onOpen?.(item.id);
          }
        }}
        {...props}
      >
        <div className="flex min-w-0 flex-1 gap-2">
          <div
            className={cn(
              "bg-accent flex aspect-square size-14 shrink-0 items-center justify-center rounded-lg transition-all duration-300",
              isActiveDropZone && "bg-primary/20 scale-105",
            )}
          >
            {isActiveDropZone ? (
              <FolderOpenIcon className="text-primary size-9" />
            ) : (
              <FolderIcon className="text-muted-foreground size-9 transition-transform duration-300 group-hover:scale-105" />
            )}
          </div>
          <CardHeader className="flex min-w-0 flex-1 flex-col justify-center gap-0! p-0">
            <CardTitle className="w-full truncate text-left">
              {item.name}
            </CardTitle>
            {folder === undefined ? (
              <CardDescription className="truncate">
                {item.owner.full_name}
              </CardDescription>
            ) : (
              <FolderCounts folder={folder} />
            )}
          </CardHeader>
        </div>

        {canManage ? (
          <div className="flex items-center" data-card-menu>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Więcej opcji"
                className="data-popup-open:bg-ring/30 dark:data-popup-open:bg-ring flex h-10 cursor-pointer items-center rounded-md"
              >
                <EllipsisVerticalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-full">
                <DropdownMenuItem onClick={() => onRename?.(item.id)}>
                  <PencilIcon />
                  Zmień nazwę
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onMove?.(item.id)}>
                  <FolderInputIcon />
                  Przenieś do…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDelete?.(item.id)}>
                  <TrashIcon />
                  Usuń Folder
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
