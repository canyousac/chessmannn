// Registration workspace — one form-editor instance shared by every tab.
//
// The layout owns the editor state so the header Save action, the Form tab
// and the Settings tab all read and write the SAME draft. No second data layer:
// this is the existing `useRegistrationFormEditor` hook, hoisted.
//
// The Form details panel owns its own mutation and reports a save handle
// (FeeSaveHandle); the provider holds that handle so the single header Save
// button can persist the fee together with the shared draft.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import {
  useRegistrationFormEditor,
  type RegistrationFormEditor,
} from "@/components/registration/center/useRegistrationFormEditor";
import type { FeeSaveHandle } from "@/components/payment/settings/EntryFeeEditor";

export interface RegistrationFormEditorContextValue extends RegistrationFormEditor {
  /** Save handle reported by the open fee panel, if any. */
  feeSave: FeeSaveHandle | null;
  setFeeSave: (handle: FeeSaveHandle | null) => void;
  onDelete: () => void;
  deleteBusy: boolean;
}

const FormEditorContext = createContext<RegistrationFormEditorContextValue | null>(null);

export function RegistrationFormEditorProvider({
  tournamentId,
  eventId,
  targetName,
  onDelete,
  deleteBusy,
  children,
}: {
  tournamentId?: string | undefined;
  /** Set instead of `tournamentId` when the form targets a whole event. */
  eventId?: string | undefined;
  targetName: string | undefined;
  onDelete: () => void;
  deleteBusy: boolean;
  children: ReactNode;
}) {
  const editor = useRegistrationFormEditor({ tournamentId, eventId }, targetName);
  const [feeSave, setFeeSave] = useState<FeeSaveHandle | null>(null);

  // Ctrl/Cmd+Z undoes the last unsaved change (Word-style). Inside text
  // inputs the browser's own per-field undo wins, so we leave those alone.
  const { undo } = editor;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "z") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest("input, textarea, select, [contenteditable]") || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo]);
  return (
    <FormEditorContext.Provider value={{ ...editor, feeSave, setFeeSave, onDelete, deleteBusy }}>
      {children}
    </FormEditorContext.Provider>
  );
}

export function useFormEditorContext(): RegistrationFormEditorContextValue {
  const editor = useContext(FormEditorContext);
  if (!editor) throw new Error("useFormEditorContext must be used inside the registration layout");
  return editor;
}
