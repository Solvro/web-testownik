export function isInputElement(target: HTMLElement): boolean {
  const tagName = target.tagName.toLowerCase();
  return (
    (tagName === "input" || tagName === "textarea") &&
    (target as HTMLInputElement).type !== "checkbox"
  );
}

/** Whether a dialog or a menu is open, which then owns the keyboard. */
export function isModalOpen(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [role="menu"]',
    ),
  );
}
