"use client";

import { FOLDER_NAME_MAX_LENGTH } from "@testownik/core/quiz/folders";
import { LoaderCircleIcon } from "lucide-react";
import { useState } from "react";

import { FolderSelect } from "@/components/quiz/folder-select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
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

/** Closes itself once `onSubmit` resolves to `true`. */
type Submit<T> = (value: T) => Promise<boolean>;

function SubmitButton({ pending, label }: { pending: boolean; label: string }) {
  return (
    <Button type="submit" disabled={pending}>
      {pending ? <LoaderCircleIcon className="animate-spin" /> : null}
      {label}
    </Button>
  );
}

interface FolderNameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  initialName: string;
  onSubmit: Submit<string>;
}

function FolderNameForm({
  title,
  submitLabel,
  initialName,
  onSubmit,
  onOpenChange,
}: Omit<FolderNameDialogProps, "open">) {
  const [name, setName] = useState(initialName);
  const [pending, setPending] = useState(false);
  const trimmed = name.trim();
  const error =
    trimmed.length === 0
      ? "Nazwa folderu nie może być pusta."
      : trimmed.length > FOLDER_NAME_MAX_LENGTH
        ? `Nazwa może mieć najwyżej ${String(FOLDER_NAME_MAX_LENGTH)} znaków.`
        : null;

  const handleSubmit = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (error !== null || pending) {
      return;
    }
    setPending(true);
    const done = await onSubmit(trimmed);
    setPending(false);
    if (done) {
      onOpenChange(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <div className="space-y-2">
        <div className="flex gap-2">
          <Input
            aria-label="Nazwa folderu"
            value={name}
            placeholder="Nowy folder"
            onChange={(event) => {
              setName(event.target.value);
            }}
            aria-invalid={error !== null}
            aria-describedby="folder-name-error"
            className="bg-background/30! flex flex-1"
          />
          <Button
            type="submit"
            className="flex items-center justify-center"
            disabled={pending || error !== null}
          >
            {pending ? (
              <LoaderCircleIcon className="animate-spin" />
            ) : (
              <span>{submitLabel}</span>
            )}
          </Button>
        </div>
        {error !== null && name !== initialName ? (
          <p id="folder-name-error" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function FolderNameDialog({ open, ...props }: FolderNameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        {/* Mounted per opening, so the field starts from `initialName`. */}
        {open ? <FolderNameForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

interface MoveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Preselected destination; `null` is the root folder. */
  initialFolderId: string | null;
  excludeFolderId?: string;
  onSubmit: Submit<string | null>;
}

function MoveForm({
  title,
  description,
  initialFolderId,
  excludeFolderId,
  onSubmit,
  onOpenChange,
}: Omit<MoveDialogProps, "open">) {
  const [folderId, setFolderId] = useState(initialFolderId);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    if (folderId === initialFolderId) {
      onOpenChange(false);
      return;
    }
    setPending(true);
    const done = await onSubmit(folderId);
    setPending(false);
    if (done) {
      onOpenChange(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description === undefined ? null : (
          <DialogDescription>{description}</DialogDescription>
        )}
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="move-target-folder">Folder docelowy</Label>
        <FolderSelect
          id="move-target-folder"
          value={folderId}
          onChange={setFolderId}
          excludeFolderId={excludeFolderId}
          disabled={pending}
        />
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline">Anuluj</Button>} />
        <SubmitButton pending={pending} label="Przenieś" />
      </DialogFooter>
    </form>
  );
}

export function MoveDialog({ open, ...props }: MoveDialogProps) {
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent>{open ? <MoveForm {...props} /> : null}</DialogContent>
    </Dialog>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Anuluj</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onOpenChange(false);
              void onConfirm();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
