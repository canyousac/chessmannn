import { ArrowUp } from "lucide-react";
import { forwardRef, useState, type KeyboardEvent } from "react";

import { ChessManagerAISuggestions } from "./ChessManagerAISuggestions";

export const ChessManagerAIComposer = forwardRef<
  HTMLTextAreaElement,
  {
    onSend: (text: string) => void;
    disabled?: boolean;
    suggestions?: readonly string[];
  }
>(function ChessManagerAIComposer({ onSend, disabled, suggestions = [] }, ref) {
  const [value, setValue] = useState("");
  const canSend = value.trim().length > 0 && !disabled;

  const submit = () => {
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="sa-comp">
      <ChessManagerAISuggestions questions={suggestions} onSelect={onSend} disabled={disabled} />
      <form
        className="sa-box"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor="cm-ai-input" className="sr-only">
          Message Square AI
        </label>
        <textarea
          id="cm-ai-input"
          ref={ref}
          rows={1}
          value={value}
          autoComplete="off"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask about this tournament or chess…"
        />
        <button type="submit" className="sa-send" disabled={!canSend} aria-label="Send message">
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      </form>
      <p className="sa-foot">AI-generated · Verify official results on the tournament page</p>
    </div>
  );
});
