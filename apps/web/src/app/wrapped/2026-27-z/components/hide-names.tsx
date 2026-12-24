"use client";

import { useId } from "react";

import { Switch } from "@/components/ui/switch";

/** For showing the screen to others. */
export function HideNames({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id} className="text-base">
        Ukryj nazwy quizów
      </label>
    </div>
  );
}
