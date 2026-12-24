/**
 * Shapes returned by the public blog API, `GET /api/blog/posts/` (paginated
 * with `?limit=`/`?offset=`).
 */

/** A post in the list. */
export interface BlogPostSummary {
  id: string;
  title: string;
  slug: string;
  /** Short summary for list views; may be empty. */
  excerpt: string;
  /** ISO 8601. The API only returns posts that are already published. */
  published_at: string;
  author_name: string | null;
}

/** A single post, `GET /api/blog/posts/{slug}/`. */
export interface BlogPost extends BlogPostSummary {
  /** Markdown with LaTeX. */
  content: string;
  created_at: string;
  updated_at: string;
}
