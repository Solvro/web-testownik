"use client";

import {
  buildFolderOptions,
  isFolderWithin,
} from "@testownik/core/quiz/folders";
import { FolderIcon, HomeIcon } from "lucide-react";
import { useMemo } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useUserFolders } from "@/hooks/use-folders";
import { cn } from "@/lib/utils";

interface FolderSelectProps {
  /** `null` is the root folder. */
  value: string | null;
  onChange: (folderId: string | null) => void;
  /** Hides this folder and everything below it, e.g. when moving it. */
  excludeFolderId?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Picks one of the user's regular folders. Archive and trash are left out:
 * quizzes reach them through their own actions.
 */
export function FolderSelect({
  value,
  onChange,
  excludeFolderId,
  id,
  disabled = false,
  className,
}: FolderSelectProps) {
  const { data: folders, isLoading, isError } = useUserFolders();
  const options = useMemo(() => {
    const all = buildFolderOptions(folders ?? []);
    return excludeFolderId === undefined
      ? all
      : all.filter(
          (option) =>
            !isFolderWithin(folders ?? [], option.folder.id, excludeFolderId),
        );
  }, [folders, excludeFolderId]);
  const root = options.at(0)?.folder;

  // A folder from the URL that is gone or not the user's falls back to the root.
  const selected =
    value !== null && options.some((option) => option.folder.id === value)
      ? value
      : root?.id;

  return (
    <Select
      value={selected ?? null}
      onValueChange={(folderId) => {
        if (typeof folderId === "string") {
          onChange(folderId === root?.id ? null : folderId);
        }
      }}
      items={options.map((option) => ({
        value: option.folder.id,
        label: option.path.join(" / "),
      }))}
      disabled={disabled || isLoading || isError || options.length === 0}
    >
      <SelectTrigger
        id={id}
        className={cn("w-full pr-3 pl-3.5", className)}
        aria-label="Folder docelowy"
      >
        <SelectValue
          placeholder={
            isError ? "Nie udało się wczytać folderów" : "Wczytywanie folderów…"
          }
        />
      </SelectTrigger>
      <SelectContent className="p-1.5">
        {options.map((option) => (
          <SelectItem
            key={option.folder.id}
            value={option.folder.id}
            className="py-2.5 pl-3"
          >
            <span
              className="flex min-w-0 items-center gap-2.5"
              style={{
                paddingInlineStart: `${String(option.depth * 0.75)}rem`,
              }}
            >
              {option.depth === 0 ? (
                <HomeIcon className="size-4 shrink-0" />
              ) : (
                <FolderIcon className="size-4 shrink-0" />
              )}
              <span className="truncate">{option.folder.name}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
