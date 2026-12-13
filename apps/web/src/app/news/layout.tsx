import type { Metadata } from "next";
import type { ReactNode } from "react";

import { env } from "@/env";

export const metadata: Metadata = {
  metadataBase: new URL(env.NEXT_PUBLIC_SITE_URL),
};

export default function NewsLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return children;
}
