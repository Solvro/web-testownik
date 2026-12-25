import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  screen,
  render as testingRender,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BlogPost } from "@testownik/core/blog/types";
import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import NewsPostPage, {
  generateMetadata as postMetadata,
} from "@/app/news/[slug]/page";
import { NewsFeed } from "@/app/news/news-feed";
import NewsPage, { generateMetadata as listMetadata } from "@/app/news/page";
import sitemap from "@/app/sitemap";
import { newsPostUrl, newsUrl, serializeJsonLd } from "@/lib/news";

const { getPosts, getPost, getSlugs, notFound, getClientPosts } = vi.hoisted(
  () => ({
    getSlugs: vi.fn(),
    getClientPosts: vi.fn(),
    getPosts: vi.fn(),
    getPost: vi.fn(),
    notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
  }),
);

vi.mock("@/lib/blog.server", () => ({
  blogService: { getPosts },
  getNewsPost: getPost,
  getNewsSlugs: getSlugs,
}));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/server", () => ({ connection: vi.fn() }));

vi.mock("@/services", () => ({
  getBlogService: () => ({
    getPosts: getClientPosts,
  }),
}));

function render(ui: ReactElement) {
  return testingRender(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {ui}
    </QueryClientProvider>,
  );
}

const observerCallbacks = new Set<() => void>();

/** Reports every observed element as visible, as if the reader scrolled down. */
function scrollToEnd() {
  act(() => {
    for (const notify of observerCallbacks) {
      notify();
    }
  });
}

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private readonly notify: () => void;
      private readonly targets = new Set<Element>();

      constructor(callback: IntersectionObserverCallback) {
        this.notify = () => {
          callback(
            [...this.targets].map(
              (target) =>
                ({ target, isIntersecting: true }) as IntersectionObserverEntry,
            ),
            this as unknown as IntersectionObserver,
          );
        };
        observerCallbacks.add(this.notify);
      }

      observe(target: Element) {
        this.targets.add(target);
      }

      unobserve(target: Element) {
        this.targets.delete(target);
      }

      disconnect() {
        observerCallbacks.delete(this.notify);
      }
    },
  );
});

const post: BlogPost = {
  id: "test-post",
  slug: "nowosci",
  title: "Nowości w Testowniku",
  excerpt: "Poznaj najnowsze zmiany.",
  author_name: "Ada Lovelace",
  published_at: "2026-11-01T10:00:00Z",
  created_at: "2026-10-30T10:00:00Z",
  updated_at: "2026-11-01T12:00:00Z",
  content: [
    "## Wzory",
    "",
    "To jest **ważne**: $x^2$.",
    "",
    "```js",
    "const value = 1;",
    "console.log(value);",
    "```",
    "",
    "| Funkcja | Status |",
    "| --- | --- |",
    "| Quiz | Gotowe |",
  ].join("\n"),
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  observerCallbacks.clear();
  vi.clearAllMocks();
});

it("renders the first posts with links, dates, and excerpts without pagination", async () => {
  getPosts.mockResolvedValue({ count: 21, results: [post] });
  const { container } = render(await NewsPage());
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

  expect(getPosts).toHaveBeenCalledWith(10, 0);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    "Co nowego",
  );
  expect(screen.getByRole("link", { name: post.title })).toHaveAttribute(
    "href",
    "/news/nowosci",
  );
  expect(screen.getByText(post.excerpt)).toBeVisible();
  expect(screen.getByText("1 listopada 2026")).toHaveAttribute(
    "datetime",
    post.published_at,
  );
  expect(
    screen.queryByRole("navigation", { name: "Strony aktualności" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Wczytaj więcej" })).toBeVisible();
  const jsonLd = container.querySelector('script[type="application/ld+json"]');
  expect(JSON.parse(jsonLd?.textContent ?? "{}")).toMatchObject({
    "@type": "CollectionPage",
    mainEntity: {
      itemListElement: [{ position: 1, url: newsPostUrl(post.slug) }],
    },
  });
});

it("shows an empty state without a period selector", async () => {
  getPosts.mockResolvedValue({ count: 0, results: [] });
  render(await NewsPage());
  expect(screen.getByText(/Nie ma jeszcze żadnych aktualności/)).toBeVisible();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();

  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(getPosts).toHaveBeenLastCalledWith(10, 0);
  expect(notFound).not.toHaveBeenCalled();
});

it("generates canonical news and article metadata", async () => {
  getPost.mockResolvedValue(post);
  expect(listMetadata()).toMatchObject({
    title: "Co nowego",
    alternates: { canonical: newsUrl() },
    openGraph: { images: [{ url: "/opengraph-image.png" }] },
  });
  expect(
    await postMetadata({ params: Promise.resolve({ slug: post.slug }) }),
  ).toMatchObject({
    title: post.title,
    description: post.excerpt,
    authors: [{ name: post.author_name }],
    alternates: { canonical: newsPostUrl(post.slug) },
    openGraph: { type: "article", publishedTime: post.published_at },
  });
});

it("renders the full article with LaTeX, intact code, GFM tables, and structured data", async () => {
  getPost.mockResolvedValue(post);
  const { container } = render(
    await NewsPostPage({ params: Promise.resolve({ slug: post.slug }) }),
  );

  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    post.title,
  );
  expect(screen.getByText("Ada Lovelace")).toBeVisible();
  expect(container.querySelector(".katex")).toBeInTheDocument();
  expect(container.querySelector("pre code")?.textContent).toBe(
    "const value = 1;\nconsole.log(value);\n",
  );
  expect(screen.getByRole("table")).toBeVisible();
  expect(
    JSON.parse(
      container.querySelector('script[type="application/ld+json"]')
        ?.textContent ?? "{}",
    ),
  ).toMatchObject({
    "@type": "BlogPosting",
    headline: post.title,
    datePublished: post.published_at,
    author: { name: post.author_name },
  });
});

it("keeps the post title as the only top-level heading", async () => {
  getPost.mockResolvedValue({ ...post, content: "# Nagłówek w treści" });
  render(await NewsPostPage({ params: Promise.resolve({ slug: post.slug }) }));

  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(
    screen.getByRole("heading", { level: 2, name: "Nagłówek w treści" }),
  ).toBeVisible();
});

it("lists every post in the sitemap", async () => {
  getSlugs.mockResolvedValue(["nowosci", "wersja 2"]);
  const entries = await sitemap();
  const urls = entries.map(({ url }) => url);

  expect(urls).toContain(newsUrl());
  expect(urls).toContain(newsPostUrl("nowosci"));
  expect(urls).toContain(newsPostUrl("wersja 2"));
});

it("handles deleted authors and keeps script delimiters escaped in structured data", async () => {
  getPost.mockResolvedValue({ ...post, author_name: null });
  render(await NewsPostPage({ params: Promise.resolve({ slug: post.slug }) }));
  expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
  const title = "</script><script>alert(1)</script>";
  const serialized = serializeJsonLd({ title });
  expect(serialized).not.toContain("<");
  expect(JSON.parse(serialized)).toEqual({ title });
});

const initialFeedPosts = Array.from({ length: 10 }, (_, index) => ({
  ...post,
  id: `post-${index.toString()}`,
  slug: `wpis-${index.toString()}`,
  title: `Wpis ${index.toString()}`,
}));

it("automatically appends posts and stops at the end", async () => {
  const nextPost = {
    ...post,
    id: "last-post",
    slug: "ostatni",
    title: "Ostatni wpis",
  };
  const fetchPosts = getClientPosts;
  fetchPosts.mockResolvedValue({ count: 11, results: [nextPost] });
  render(
    <NewsFeed
      initialPosts={{
        count: 11,
        results: initialFeedPosts,
        next: "next",
        previous: null,
      }}
    />,
  );

  expect(fetchPosts).not.toHaveBeenCalled();
  scrollToEnd();

  expect(
    await screen.findByRole("link", { name: "Ostatni wpis" }),
  ).toBeVisible();
  expect(screen.getAllByRole("article")).toHaveLength(11);
  expect(fetchPosts).toHaveBeenCalledExactlyOnceWith(10, 10);
  expect(
    screen.queryByRole("button", { name: "Wczytaj więcej" }),
  ).not.toBeInTheDocument();
});

it("preserves existing posts after a failed load and lets the reader retry", async () => {
  const user = userEvent.setup();
  getClientPosts.mockRejectedValueOnce(new Error("Network error"));
  getClientPosts.mockResolvedValueOnce({
    count: 11,
    results: [{ ...post, id: "recovered", title: "Wczytany po ponowieniu" }],
  });
  render(
    <NewsFeed
      initialPosts={{
        count: 11,
        results: initialFeedPosts,
        next: "next",
        previous: null,
      }}
    />,
  );
  scrollToEnd();

  const retry = await screen.findByRole("button", { name: "Spróbuj ponownie" });
  expect(screen.getAllByRole("article")).toHaveLength(10);
  expect(getClientPosts).toHaveBeenCalledTimes(1);
  await user.click(retry);
  expect(
    await screen.findByRole("link", { name: "Wczytany po ponowieniu" }),
  ).toBeVisible();
  expect(getClientPosts).toHaveBeenCalledTimes(2);
});

it("stops on an empty response even if the count is stale", async () => {
  getClientPosts.mockResolvedValue({ count: 20, results: [] });
  render(
    <NewsFeed
      initialPosts={{
        count: 20,
        results: initialFeedPosts,
        next: "next",
        previous: null,
      }}
    />,
  );
  scrollToEnd();

  await waitFor(() => {
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  expect(screen.getAllByRole("article")).toHaveLength(10);
  expect(getClientPosts).toHaveBeenCalledTimes(1);
});
