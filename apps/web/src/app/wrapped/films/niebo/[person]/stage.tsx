"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

import { createSemester } from "../../../2026-27-z/story/semester";
import { people } from "../../../2026-27-z/test-data/reports";

const Film = dynamic(
  async () => {
    const { Film: Niebo } = await import("../../_niebo/film");
    return Niebo;
  },
  { ssr: false },
);

export function Stage({ person }: { person: keyof typeof people }) {
  const router = useRouter();
  const semester = useMemo(() => createSemester(people[person]), [person]);
  const leave = () => {
    router.push("/wrapped");
  };
  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black">
      <Film semester={semester} onNumbers={leave} onClose={leave} />
    </div>
  );
}
