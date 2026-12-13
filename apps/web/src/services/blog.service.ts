import { BaseApiService } from "./base-api.service";

export interface BlogPostSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  published_at: string;
  author_name: string | null;
}

export interface BlogPost extends BlogPostSummary {
  content: string;
  created_at: string;
  updated_at: string;
}

export interface BlogPostPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: BlogPostSummary[];
}

export class BlogService extends BaseApiService {
  async getPosts(limit = 10, offset = 0): Promise<BlogPostPage> {
    const response = await this.getPublic<BlogPostPage>("blog/posts/", {
      limit,
      offset,
    });
    return response.data;
  }

  /** Recent published posts, with pagination for the news list. */
  async getRecentPosts(
    days = 7,
    limit = 10,
    offset = 0,
  ): Promise<BlogPostPage> {
    const response = await this.getPublic<BlogPostPage>("blog/posts/", {
      recent: days,
      limit,
      offset,
    });
    return response.data;
  }

  async getPost(slug: string): Promise<BlogPost> {
    const response = await this.getPublic<BlogPost>(
      `blog/posts/${encodeURIComponent(slug)}/`,
    );
    return response.data;
  }
}
