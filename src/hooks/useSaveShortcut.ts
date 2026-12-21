import { useEffect } from "react";

/**
 * Global Ctrl+S / Cmd+S save shortcut for the workspace.
 *
 * Any save button marked with `data-save-shortcut` participates: pressing
 * Ctrl+S (Windows/Linux) or Cmd+S (macOS) clicks the first visible, enabled
 * marked button, so the shortcut always follows the save control the user
 * can currently see (page toolbars, dialogs, panels).
 */
export function useSaveShortcut() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "s" || !(event.ctrlKey || event.metaKey)) return;
      if (event.altKey || event.shiftKey) return;
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>("button[data-save-shortcut]"),
      );
      const target = buttons.find((button) => !button.disabled && button.offsetParent !== null);
      if (!target) return;
      event.preventDefault();
      target.click();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
