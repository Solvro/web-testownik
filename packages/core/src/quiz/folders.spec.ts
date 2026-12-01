import { describe, expect, it } from "vitest";

import {
  buildFolderOptions,
  findRootFolder,
  findSpecialFolder,
  folderContainsQuizzes,
  isFolderWithin,
} from "./folders";
import type { Folder } from "./types";

const folder = (overrides: Partial<Folder> & Pick<Folder, "id">): Folder => ({
  name: overrides.id,
  created_at: "2026-01-01T00:00:00Z",
  parent: "root",
  quizzes: [],
  subfolders: [],
  folder_type: "regular",
  ...overrides,
});

const folders: Folder[] = [
  folder({
    id: "root",
    name: "Moje quizy",
    parent: null,
    subfolders: ["archive", "trash", "b", "a"],
  }),
  folder({ id: "archive", folder_type: "archive", quizzes: ["q-archived"] }),
  folder({ id: "trash", folder_type: "trash", quizzes: ["q-deleted"] }),
  folder({ id: "b", name: "Bazy", subfolders: ["b1"] }),
  folder({ id: "a", name: "Algebra" }),
  folder({ id: "b1", name: "Semestr 1", parent: "b", quizzes: ["q1"] }),
];

describe("findRootFolder / findSpecialFolder", () => {
  it("finds the root, archive and trash folders", () => {
    expect(findRootFolder(folders)?.id).toBe("root");
    expect(findSpecialFolder(folders, "archive")?.id).toBe("archive");
    expect(findSpecialFolder(folders, "trash")?.id).toBe("trash");
  });
});

describe("buildFolderOptions", () => {
  it("lists regular folders depth first, sorted by name", () => {
    const options = buildFolderOptions(folders);
    expect(options.map((option) => option.folder.id)).toEqual([
      "root",
      "a",
      "b",
      "b1",
    ]);
    expect(options.map((option) => option.depth)).toEqual([0, 1, 1, 2]);
    expect(options[3].path).toEqual(["Moje quizy", "Bazy", "Semestr 1"]);
  });

  it("returns nothing without a root folder", () => {
    expect(buildFolderOptions(folders.slice(1))).toEqual([]);
  });
});

describe("folderContainsQuizzes", () => {
  it("looks through nested subfolders", () => {
    expect(folderContainsQuizzes(folders, "b")).toBe(true);
    expect(folderContainsQuizzes(folders, "a")).toBe(false);
  });
});

describe("isFolderWithin", () => {
  it("matches the folder itself and its descendants", () => {
    expect(isFolderWithin(folders, "b1", "b")).toBe(true);
    expect(isFolderWithin(folders, "b", "b")).toBe(true);
    expect(isFolderWithin(folders, "a", "b")).toBe(false);
  });
});
