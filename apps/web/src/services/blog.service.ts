import type { BlogPost, BlogPostSummary } from "@testownik/core/blog/types";
import type { ApiPaginatedResponse } from "@testownik/core/common";

import { BaseApiService } from "./base-api.service";

export type BlogPostPage = ApiPaginatedResponse<BlogPostSummary>;

export class BlogService extends BaseApiService {
  /** `getRequestOptions` runs for every request, so it can hold a timeout. */
  constructor(
    baseURL: string,
    private readonly getRequestOptions: () => RequestInit = () => ({}),
  ) {
    super(baseURL);
  }

  async getPosts(limit = 10, offset = 0): Promise<BlogPostPage> {
    const response = await this.getPublic<BlogPostPage>(
      "blog/posts/",
      { limit, offset },
      this.getRequestOptions(),
    );
    return response.data;
  }

  /** Recent published posts, with pagination for the news list. */
  async getRecentPosts(
    days = 7,
    limit = 10,
    offset = 0,
  ): Promise<BlogPostPage> {
    const response = await this.getPublic<BlogPostPage>(
      "blog/posts/",
      { recent: days, limit, offset },
      this.getRequestOptions(),
    );
    return response.data;
  }

  async getPost(slug: string): Promise<BlogPost> {
    const response = await this.getPublic<BlogPost>(
      `blog/posts/${encodeURIComponent(slug)}/`,
      undefined,
      this.getRequestOptions(),
    );
    return response.data;
  }
}
