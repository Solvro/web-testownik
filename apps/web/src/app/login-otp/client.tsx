"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api-error";
import { OTP_EMAIL_STORAGE_KEY } from "@/lib/auth/constants";
import { getUserService } from "@/services";

function getUrlErrorMessage(errorCode: string | null): string | null {
  switch (errorCode) {
    case "missing_email": {
      return "Brak adresu e-mail. Wprowadź swój adres e-mail.";
    }
    case null:
    default: {
      return null;
    }
  }
}

export function LoginOTPPageClient() {
  const router = useRouter();
  const urlSearchParameters = useSearchParams();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState<string>("");

  const urlError = urlSearchParameters.get("error");

  const handleEmailSubmit = async (
    event: React.SubmitEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setSubmitting(true);
    try {
      await getUserService().generateOTP(email);
      setError(null);
      sessionStorage.setItem(OTP_EMAIL_STORAGE_KEY, email.trim());
      router.push("/login-otp/code");
    } catch (error_) {
      if (error_ instanceof ApiError && error_.status === 404) {
        setError("Nie znaleziono użytkownika o podanym adresie e-mail.");
      } else {
        setError(
          error_ instanceof ApiError
            ? error_.message
            : "Niezidentyfikowany błąd.",
        );
      }
      setSubmitting(false);
    }
  };

  const urlErrorMessage = getUrlErrorMessage(urlError);

  return (
    <div className="flex justify-center">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Zaloguj się za pomocą adresu e-mail</CardTitle>
          <CardDescription>
            Na Twój adres e-mail zostanie wysłany kod jednorazowy.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-sm font-medium">
                E-mail
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="E-mail"
                value={email}
                onChange={(event_) => {
                  setEmail(event_.target.value);
                }}
                required
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Wysyłanie..." : "Wyślij kod"}
            </Button>
          </form>
          {(error != null || urlErrorMessage != null) && (
            <Alert variant="destructive" className="mt-4">
              <AlertDescription>
                <p>Wystąpił błąd podczas wysyłania kodu.</p>
                <p>{error ?? urlErrorMessage}</p>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
