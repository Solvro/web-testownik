import { notFound } from "next/navigation";
import { cache } from "react";
import "server-only";

import { API_URL } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { BlogService } from "@/services/blog.service";

const SITEMAP_PAGE_SIZE = 100;

export const blogService = new BlogService(API_URL, () => ({
  next: { revalidate: 600 },
  signal: AbortSignal.timeout(3000),
}));

/** Never throws; a failed request must not take the whole sitemap down. */
export async function getNewsSlugs(): Promise<string[]> {
  const slugs = new Set<string>();
  try {
    for (let offset = 0; ; offset += SITEMAP_PAGE_SIZE) {
      const page = await blogService.getPosts(SITEMAP_PAGE_SIZE, offset);
      for (const post of page.results) {
        slugs.add(post.slug);
      }
      if (
        page.results.length === 0 ||
        offset + SITEMAP_PAGE_SIZE >= page.count
      ) {
        break;
      }
    }
  } catch (error) {
    console.error("Error fetching blog posts for the sitemap:", error);
  }
  return [...slugs];
}

// Share one fetch between the article and its metadata during a render.
export const getNewsPost = cache(async (slug: string) => {
  try {
    return await blogService.getPost(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }
    throw error;
  }
});
