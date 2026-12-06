import type {
  Folder,
  FolderCreate,
  FolderUpdate,
  Library,
} from "@testownik/core/quiz/types";

import { BaseApiService } from "./base-api.service";

/**
 * Service for the user's folders and the library view built on them.
 */
export class FolderService extends BaseApiService {
  /**
   * Contents of a folder with its breadcrumb path; the root folder when no id
   * is given.
   */
  async getLibrary(folderId?: string): Promise<Library> {
    const path = folderId === undefined ? "library/" : `library/${folderId}/`;
    const response = await this.get<Library>(path);
    return response.data;
  }

  /**
   * All folders the user owns, including the root, archive and trash folders.
   */
  async getFolders(): Promise<Folder[]> {
    const response = await this.get<Folder[]>("folders/");
    return response.data;
  }

  async getFolder(folderId: string): Promise<Folder> {
    const response = await this.get<Folder>(`folders/${folderId}/`);
    return response.data;
  }

  async createFolder(folderData: FolderCreate): Promise<Folder> {
    const response = await this.post<Folder>("folders/", folderData);
    return response.data;
  }

  /**
   * Rename a folder. The archive and trash folders cannot be renamed.
   */
  async updateFolder(
    folderId: string,
    folderData: FolderUpdate,
  ): Promise<Folder> {
    const response = await this.patch<Folder>(
      `folders/${folderId}/`,
      folderData,
    );
    return response.data;
  }

  /**
   * Move a folder under another one. The root, archive and trash folders
   * cannot be moved, and nothing can be moved into the archive or trash.
   */
  async moveFolder(folderId: string, parentId: string): Promise<void> {
    await this.post<{ status: string }>(`folders/${folderId}/move/`, {
      parent_id: parentId,
    });
  }

  /**
   * Delete a folder together with its subfolders. The backend refuses while
   * any quiz is left in them, so move the quizzes out first.
   */
  async deleteFolder(folderId: string): Promise<void> {
    await this.delete(`folders/${folderId}/`);
  }
}
