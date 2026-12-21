import { useEffect, useRef } from "react";

import { ChessManagerAIError } from "./ChessManagerAIError";
import { ChessManagerAILoading } from "./ChessManagerAILoading";
import { ChessManagerAIMessage } from "./ChessManagerAIMessage";
import type { ChessManagerAIMessage as Message, ChessManagerAIStatus } from "./types";

export function ChessManagerAIMessageList({
  messages,
  status,
  errorMessage,
  onRetry,
  onCopy,
}: {
  errorMessage?: string;
  messages: readonly Message[];
  status: ChessManagerAIStatus;
  onRetry: () => void;
  onCopy?: (text: string) => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, status]);

  return (
    <>
      <ol className="contents" aria-label="Conversation" aria-live="polite">
        {messages.map((message) => (
          <ChessManagerAIMessage key={message.id} message={message} onCopy={onCopy} />
        ))}
      </ol>
      {status === "loading" && <ChessManagerAILoading />}
      {status === "error" && <ChessManagerAIError message={errorMessage} onRetry={onRetry} />}
      <div ref={endRef} />
    </>
  );
}
