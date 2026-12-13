import { useQueryClient } from "@tanstack/react-query";
import type { QuizWithUserProgress } from "@testownik/core/quiz/types";
import { MessageSquareWarningIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useContext, useState } from "react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api-error";
import { AppContext } from "@/app-context";
import { quizDetailQueryKey } from "@/components/quiz/helpers/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getUserService } from "@/services";

interface ReportBugDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_FORM_STATE = {
  name: "",
  email: "",
  title: "",
  content: "",
  sendDiagnostics: false,
  diagnostic: "",
  reportType: "bug",
};

export function ReportBugDialog({ open, onOpenChange }: ReportBugDialogProps) {
  const appContext = useContext(AppContext);
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const [form, setForm] = useState(DEFAULT_FORM_STATE);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [isSending, setIsSending] = useState(false);

  const quizId = /^\/quiz\/([^/]+)/.exec(pathname)?.[1] ?? null;
  const currentQuiz =
    quizId == null
      ? undefined
      : queryClient.getQueryData<QuizWithUserProgress>(
          quizDetailQueryKey(quizId),
        );
  const canEditCurrentQuiz =
    currentQuiz != null && (currentQuiz.can_edit ?? false);

  const validateForm = () => {
    const errors: Record<string, string> = {};

    if (!form.name.trim()) {
      errors.name = "Podaj swoje imię.";
    }
    if (form.email.trim() && !EMAIL_REGEX.test(form.email.trim())) {
      errors.email = "Podaj poprawny adres e-mail.";
    }
    if (!form.title.trim()) {
      errors.title = "Podaj tytuł zgłoszenia.";
    }
    if (!form.content.trim()) {
      errors.content = "Podaj treść zgłoszenia.";
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleChange = (
    event_: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { id, value, type, checked } = event_.target as HTMLInputElement;
    setForm((previous) => ({
      ...previous,
      [id]: type === "checkbox" ? checked : value,
    }));

    // Clear the error message for this field when user types
    setFormErrors((previous) => ({
      ...previous,
      [id]: "",
    }));
  };

  const handleSend = () => {
    setIsSending(true);

    if (!validateForm()) {
      setIsSending(false);
      return;
    }

    if (form.sendDiagnostics) {
      const diagnostics = {
        userAgent: navigator.userAgent,
        // eslint-disable-next-line @typescript-eslint/no-deprecated
        platform: navigator.platform,
        // eslint-disable-next-line @typescript-eslint/no-deprecated
        vendor: navigator.vendor,

        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        outerWidth: window.outerWidth,
        outerHeight: window.outerHeight,

        quiz_id: quizId,

        location: window.location.href,
        user_id: appContext.user?.user_id,
        account_type: appContext.user?.account_type,
        is_authenticated: appContext.isAuthenticated,
      };
      form.diagnostic = JSON.stringify(diagnostics, null, 2);
    }

    getUserService()
      .sendFeedback({
        ...form,
        sendDiagnostics: form.sendDiagnostics ? "true" : "false",
      })
      .then(() => {
        setForm(DEFAULT_FORM_STATE);
        onOpenChange(false);
        toast.success("Dziękujemy za zgłoszenie!");
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.type === "validation_error") {
          setFormErrors(
            Object.fromEntries(
              error.errors.flatMap(({ attr, detail }) =>
                attr === null ? [] : [[attr, detail]],
              ),
            ),
          );
          toast.error(error.message);
          return;
        }
        toast.error("Wystąpił błąd podczas wysyłania zgłoszenia!");
        console.error(error);
      })
      .finally(() => {
        setIsSending(false);
      });
  };

  const reportType = [
    { label: "Błąd", value: "bug" },
    { label: "Propozycja", value: "enhancement" },
    { label: "Pytanie", value: "question" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Zgłoszenie błędu lub sugestia</DialogTitle>
          <DialogDescription>
            Opisz problem lub propozycję ulepszenia Testownika
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          {quizId != null && !canEditCurrentQuiz && (
            <Alert
              variant="default"
              className="border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-900/20"
            >
              <AlertDescription>
                <span>
                  Ten formularz służy do zgłaszania błędów w aplikacji. Jeśli
                  chcesz zgłosić błąd w quizie, użyj przycisku
                  <MessageSquareWarningIcon className="mx-1 inline-block size-4 align-text-top" />
                  w interfejsie quizu.
                </span>
              </AlertDescription>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-sm font-medium">
                Twoja nazwa
              </Label>
              <Input
                id="name"
                disabled={isSending}
                placeholder="Jan Kowalski"
                value={form.name}
                onChange={handleChange}
                aria-invalid={Boolean(formErrors.name)}
              />
              {formErrors.name ? (
                <p className="text-destructive text-xs">{formErrors.name}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="email" className="text-sm font-medium">
                Adres e-mail (opcjonalnie)
              </Label>
              <Input
                id="email"
                type="email"
                disabled={isSending}
                placeholder="jan.kowalski@solvro.pl"
                value={form.email}
                onChange={handleChange}
                aria-invalid={Boolean(formErrors.email)}
              />
              {formErrors.email ? (
                <p className="text-destructive text-xs">{formErrors.email}</p>
              ) : null}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="title" className="text-sm font-medium">
              Tytuł
            </Label>
            <Input
              id="title"
              disabled={isSending}
              placeholder="Tytuł zgłoszenia"
              value={form.title}
              onChange={handleChange}
              aria-invalid={Boolean(formErrors.title)}
            />
            {formErrors.title ? (
              <p className="text-destructive text-xs">{formErrors.title}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="content" className="text-sm font-medium">
              Treść
            </Label>
            <Textarea
              id="content"
              disabled={isSending}
              placeholder="Treść zgłoszenia"
              value={form.content}
              onChange={handleChange}
              aria-invalid={Boolean(formErrors.content)}
            />
            {formErrors.content ? (
              <p className="text-destructive text-xs">{formErrors.content}</p>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex h-fit items-center gap-3">
              <Checkbox
                id="sendDiagnostics"
                checked={form.sendDiagnostics}
                onCheckedChange={() => {
                  setForm((previous) => ({
                    ...previous,
                    sendDiagnostics: !previous.sendDiagnostics,
                  }));
                }}
                disabled={isSending}
              />
              <Label htmlFor="sendDiagnostics">Wyślij dane diagnostyczne</Label>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reportType" className="text-sm font-medium">
                Typ zgłoszenia
              </Label>

              <Select
                items={reportType}
                value={form.reportType}
                onValueChange={(value) => {
                  setForm((previous) => ({
                    ...previous,
                    reportType: value ?? form.reportType,
                  }));
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {reportType.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <DialogFooter className="pt-6">
          <DialogClose
            render={<Button variant="outline">Anuluj</Button>}
          ></DialogClose>
          <Button disabled={isSending} onClick={handleSend}>
            Wyślij formularz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
