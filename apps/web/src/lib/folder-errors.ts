/**
 * The API reports folder errors in English, as `Error("<detail> (<status>)")`
 * from `BaseApiService`; this turns them into messages for the user.
 */
const KNOWN_ERRORS: [pattern: RegExp, message: string][] = [
  [
    /already exists in this destination/i,
    "W tym miejscu jest już folder o tej nazwie.",
  ],
  [
    /into itself|into its own subfolder/i,
    "Nie można przenieść folderu do niego samego ani do jego podfolderu.",
  ],
  [
    /cannot (create subfolders in|move folders into) (archive|trash)/i,
    "Archiwum i kosz nie mogą zawierać folderów.",
  ],
  [/root folder/i, "Folderu głównego nie można zmieniać ani usuwać."],
  [
    /cannot (rename|move|delete) (archive|trash) folder/i,
    "Archiwum i kosza nie można zmieniać ani usuwać.",
  ],
  [
    /does not exist or you do not have access/i,
    "Folder nie istnieje lub nie masz do niego dostępu.",
  ],
  [/ensure this field has no more than/i, "Nazwa folderu jest za długa."],
  [
    /may not be blank|this field is required/i,
    "Nazwa folderu nie może być pusta.",
  ],
];

const STATUS_MESSAGES: Record<number, string> = {
  403: "Nie masz uprawnień do tego folderu.",
  404: "Ten folder lub quiz już nie istnieje.",
};

export function getErrorStatus(error: unknown): number | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const match = /\((\d{3})\)$/.exec(error.message);
  return match === null ? undefined : Number(match[1]);
}

export function getFolderErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (!(error instanceof Error)) {
    return fallback;
  }
  for (const [pattern, message] of KNOWN_ERRORS) {
    if (pattern.test(error.message)) {
      return message;
    }
  }
  const status = getErrorStatus(error);
  return (
    (status === undefined ? undefined : STATUS_MESSAGES[status]) ?? fallback
  );
}

/**
 * The backend answers 500 when a deleted folder still holds a quiz, so that
 * case gets its own message.
 */
export function getFolderDeleteErrorMessage(error: unknown): string {
  if (getErrorStatus(error) === 500) {
    return "Folder nie jest pusty. Przenieś lub usuń quizy, które się w nim znajdują.";
  }
  return getFolderErrorMessage(error, "Nie udało się usunąć folderu.");
}
