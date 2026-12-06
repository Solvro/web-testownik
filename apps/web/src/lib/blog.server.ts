import { notFound } from "next/navigation";
import { cache } from "react";
import "server-only";

import { API_URL } from "@/lib/api";
import { ApiRequestError } from "@/services/base-api.service";
import { BlogService } from "@/services/blog.service";

export const blogService = new BlogService(API_URL);

// Share one fetch between the article and its metadata during a render.
export const getNewsPost = cache(async (slug: string) => {
  try {
    return await blogService.getPost(slug);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) {
      notFound();
    }
    throw error;
  }
});
