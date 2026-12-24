import type { Metadata } from "next";

import { ReportProblemLink } from "@/components/feedback/report-problem-link";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "404 - Testownik Solvro",
};

export default function NotFound() {
  return (
    <div className="flex justify-center">
      <Card>
        <CardContent className="space-y-2 text-center">
          <h1 className="text-5xl font-bold">404</h1>
          <h2 className="text-2xl font-semibold">
            Strona nie została znaleziona
          </h2>

          <p className="text-muted-foreground">
            Jeśli uważasz, że to błąd, możesz{" "}
            <ReportProblemLink className="underline" />.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
