import type { Folder, FolderType } from "./types";

export const FOLDER_NAME_MAX_LENGTH = 128;

export function findRootFolder(folders: Folder[]): Folder | undefined {
  return folders.find(
    (folder) => folder.parent === null && folder.folder_type === "regular",
  );
}

export function findSpecialFolder(
  folders: Folder[],
  type: Exclude<FolderType, "regular">,
): Folder | undefined {
  return folders.find((folder) => folder.folder_type === type);
}

export interface FolderOption {
  folder: Folder;
  /** 0 for the root folder. */
  depth: number;
  /** Names from the root folder down to this one. */
  path: string[];
}

/**
 * The regular folders a quiz can be put in, depth first from the root, each
 * level sorted by name.
 */
export function buildFolderOptions(folders: Folder[]): FolderOption[] {
  const root = findRootFolder(folders);
  if (root === undefined) {
    return [];
  }

  const children = new Map<string, Folder[]>();
  for (const folder of folders) {
    if (folder.parent === null || folder.folder_type !== "regular") {
      continue;
    }
    const siblings = children.get(folder.parent) ?? [];
    siblings.push(folder);
    children.set(folder.parent, siblings);
  }

  const options: FolderOption[] = [];
  const visit = (folder: Folder, path: string[]) => {
    const ownPath = [...path, folder.name];
    options.push({ folder, depth: path.length, path: ownPath });
    const sorted = (children.get(folder.id) ?? []).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const child of sorted) {
      visit(child, ownPath);
    }
  };
  visit(root, []);
  return options;
}

/** Whether the folder or any folder below it still holds a quiz. */
export function folderContainsQuizzes(
  folders: Folder[],
  folderId: string,
): boolean {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const pending = [folderId];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const id = pending.pop();
    if (id === undefined || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const folder = byId.get(id);
    if (folder === undefined) {
      continue;
    }
    if (folder.quizzes.length > 0) {
      return true;
    }
    pending.push(...folder.subfolders);
  }
  return false;
}

/** Whether `folderId` is `ancestorId` or lies somewhere below it. */
export function isFolderWithin(
  folders: Folder[],
  folderId: string,
  ancestorId: string,
): boolean {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  let current: string | null = folderId;
  const seen = new Set<string>();
  while (current !== null && !seen.has(current)) {
    if (current === ancestorId) {
      return true;
    }
    seen.add(current);
    current = byId.get(current)?.parent ?? null;
  }
  return false;
}
