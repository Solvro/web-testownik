"use client";

/* eslint-disable react-you-might-not-need-an-effect/no-event-handler -- Loading follows IntersectionObserver visibility, including when the sentinel stays visible after a fetch. */
import { useInfiniteQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";
import { useInView } from "react-intersection-observer";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NEWS_PAGE_SIZE, formatNewsDate } from "@/lib/news";
import { getBlogService } from "@/services";
import type { BlogPostPage } from "@/services/blog.service";

const MotionLink = motion.create(Link);

export function NewsFeed({ initialPosts }: { initialPosts: BlogPostPage }) {
  const reduceMotion = useReducedMotion();
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: ["news"],
    queryFn: async ({ pageParam: offset }) =>
      getBlogService().getPosts(NEWS_PAGE_SIZE, offset),
    initialPageParam: 0,
    initialData: { pages: [initialPosts], pageParams: [0] },
    getNextPageParam: (lastPage, _pages, offset) => {
      const nextOffset = offset + lastPage.results.length;
      return lastPage.results.length > 0 && nextOffset < lastPage.count
        ? nextOffset
        : undefined;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { ref, inView } = useInView({
    rootMargin: "400px",
    fallbackInView: false,
  });

  useEffect(() => {
    if (inView && hasNextPage && !isFetching && !isFetchNextPageError) {
      void fetchNextPage();
    }
  }, [inView, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);

  const posts = [
    ...new Map(
      data.pages.flatMap((page) => page.results).map((post) => [post.id, post]),
    ).values(),
  ];

  return (
    <>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map((post) => (
          <li key={post.id} className="min-w-0">
            <article className="h-full">
              <Card className="ring-border h-full gap-0 rounded-2xl p-0 shadow-none">
                <MotionLink
                  href={`/news/${encodeURIComponent(post.slug)}`}
                  aria-labelledby={`news-post-${post.id}`}
                  initial="rest"
                  animate="rest"
                  whileHover="active"
                  whileFocus="active"
                  className="group/news-post focus-visible:ring-primary flex h-full flex-1 flex-col overflow-hidden rounded-2xl focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                >
                  <div className="relative aspect-[1.9/1] w-full shrink-0 overflow-hidden">
                    <Image
                      src="/news/default-cover.svg"
                      alt=""
                      fill
                      sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw"
                      className="object-cover transition-transform duration-500 ease-out group-hover/news-post:scale-110 group-focus-visible/news-post:scale-110 motion-reduce:transition-none"
                    />
                  </div>
                  <div className="flex flex-1 flex-col items-start gap-3 p-5 sm:p-6">
                    <div className="text-muted-foreground flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs">
                      <time dateTime={post.published_at}>
                        {formatNewsDate(post.published_at)}
                      </time>
                      {(post.author_name?.trim() ?? "") === "" ? null : (
                        <span className="truncate">{post.author_name}</span>
                      )}
                    </div>
                    <h2
                      id={`news-post-${post.id}`}
                      className="line-clamp-2 text-lg leading-snug font-semibold tracking-tight wrap-break-word"
                    >
                      {post.title}
                    </h2>
                    {post.excerpt.trim() === "" ? null : (
                      <p className="text-muted-foreground line-clamp-3 text-sm leading-relaxed wrap-break-word">
                        {post.excerpt}
                      </p>
                    )}
                    <span className="text-primary mt-auto inline-flex min-h-11 items-center gap-1.5 pt-2 text-sm font-medium">
                      Czytaj więcej
                      <svg
                        aria-hidden="true"
                        className="size-4 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <motion.path
                          className="lp-cta-shaft"
                          d="M4 12h15"
                          variants={{
                            rest: { pathLength: 0, opacity: 0 },
                            active: {
                              pathLength: reduceMotion === true ? 0 : 1,
                              opacity: reduceMotion === true ? 0 : 1,
                            },
                          }}
                          transition={{ duration: 0.2, ease: "easeOut" }}
                        />
                        <motion.path
                          className="lp-cta-chevron"
                          d="m10 7 5 5-5 5"
                          variants={{
                            rest: { x: 0 },
                            active: { x: reduceMotion === true ? 0 : 4 },
                          }}
                          transition={{ duration: 0.2, ease: "easeOut" }}
                        />
                      </svg>
                    </span>
                  </div>
                </MotionLink>
              </Card>
            </article>
          </li>
        ))}
      </ul>
      {hasNextPage ? (
        <div ref={ref} className="mt-8 flex flex-col items-center gap-3 py-4">
          <p role="status" className="text-muted-foreground text-sm">
            {isFetchingNextPage
              ? "Wczytywanie kolejnych wpisów…"
              : isFetchNextPageError
                ? "Nie udało się wczytać kolejnych wpisów. Spróbuj ponownie."
                : "Kolejne wpisy wczytają się podczas przewijania."}
          </p>
          <Button
            variant="secondary"
            disabled={isFetching}
            onClick={() => {
              void fetchNextPage();
            }}
          >
            {isFetchNextPageError ? "Spróbuj ponownie" : "Wczytaj więcej"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
