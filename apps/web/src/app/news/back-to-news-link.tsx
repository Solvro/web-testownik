"use client";

import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";

const MotionLink = motion.create(Link);

export function BackToNewsLink() {
  const reduceMotion = useReducedMotion();

  return (
    <MotionLink
      href="/news"
      initial="rest"
      animate="rest"
      whileHover="active"
      whileFocus="active"
      className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center gap-1.5 rounded-sm underline-offset-4 focus-visible:ring-2 focus-visible:outline-none"
    >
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
          d="M20 12H5"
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
          d="m14 7-5 5 5 5"
          variants={{
            rest: { x: 0 },
            active: { x: reduceMotion === true ? 0 : -4 },
          }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        />
      </svg>
      <span>Wszystkie aktualności</span>
    </MotionLink>
  );
}
