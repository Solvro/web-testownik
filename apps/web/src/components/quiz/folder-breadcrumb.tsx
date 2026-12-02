"use client";

import { useDroppable } from "@dnd-kit/react";
import type { LibraryPathEntry } from "@testownik/core/quiz/types";
import { Fragment } from "react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";

interface FolderBreadcrumbProps {
  /** From the topmost folder the user can access to the open one. */
  path: LibraryPathEntry[];
  /** Shown instead of the first folder's name. */
  rootLabel: string;
  onNavigate?: (folderId: string | null) => void;
  isDroppable?: boolean;
}

function DroppableCrumb({
  entry,
  label,
  isCurrent,
  isDroppable,
  onNavigate,
}: {
  entry: LibraryPathEntry;
  label: string;
  isCurrent: boolean;
  isDroppable: boolean;
  onNavigate: () => void;
}) {
  const { ref, isDropTarget } = useDroppable({
    id: `breadcrumb-${entry.id}`,
    disabled: !isDroppable || isCurrent,
    data: { type: "breadcrumb", folderId: entry.id },
  });

  return (
    <BreadcrumbItem ref={ref}>
      {isCurrent ? (
        <BreadcrumbLink render={<span aria-current="page" />}>
          {label}
        </BreadcrumbLink>
      ) : (
        <BreadcrumbLink
          render={<button type="button" />}
          onClick={onNavigate}
          className={cn(
            "cursor-pointer",
            isDropTarget && "font-bold text-indigo-500",
          )}
        >
          {label}
        </BreadcrumbLink>
      )}
    </BreadcrumbItem>
  );
}

export function FolderBreadcrumb({
  path,
  rootLabel,
  onNavigate,
  isDroppable = false,
}: FolderBreadcrumbProps) {
  if (path.length === 0) {
    return null;
  }

  return (
    <Breadcrumb>
      <BreadcrumbList>
        {path.map((entry, index) => (
          <Fragment key={entry.id}>
            {index > 0 ? <BreadcrumbSeparator /> : null}
            <DroppableCrumb
              entry={entry}
              label={index === 0 ? rootLabel : entry.name}
              isCurrent={index === path.length - 1}
              isDroppable={isDroppable}
              onNavigate={() => {
                onNavigate?.(index === 0 ? null : entry.id);
              }}
            />
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
