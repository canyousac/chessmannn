// "Ask ChessManager AI" — public tournament assistant (Phase 1: UI + mock).
//
// Presentation only: no network, no database. The responder prop is the seam a
// later phase replaces with the real `/api/public/ai/chat` client.

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useCallback, useEffect, useRef, useState } from "react";

import { useIsBottomSheet } from "@/components/common/ResponsiveDialog";
import { useFloatingAdVisible } from "@/lib/ads/floating-ad-visibility";
import { cn } from "@/lib/utils";

import { ChessManagerAIButton } from "./ChessManagerAIButton";
import { ChessManagerAIComposer } from "./ChessManagerAIComposer";
import { ChessManagerAIHeader } from "./ChessManagerAIHeader";
import { ChessManagerAIMessageList } from "./ChessManagerAIMessageList";
import { ChessManagerAIWelcome } from "./ChessManagerAIWelcome";
import { apiResponder } from "./api";
import { getContextualSuggestions, getEventSuggestions } from "./suggestions";
import type {
  ChessManagerAIMessage,
  ChessManagerAIResponder,
  ChessManagerAIStatus,
  SquareAIContext,
} from "./types";
import { isEventAIContext } from "./types";

let messageSeq = 0;
const nextId = () => `cm-ai-${Date.now()}-${++messageSeq}`;

export function ChessManagerAIChat({
  context,
  responder = apiResponder,
}: {
  context: SquareAIContext;
  responder?: ChessManagerAIResponder;
}) {
  const isSheet = useIsBottomSheet();
  // Launcher steps aside while a floating sponsored card is visible; chat state is kept.
  const adVisible = useFloatingAdVisible();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChessManagerAIMessage[]>([]);
  const [status, setStatus] = useState<ChessManagerAIStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const isEvent = isEventAIContext(context);
  const scopeKey = isEvent ? `event:${context.eventSlug}` : `tournament:${context.tournamentId}`;

  // Switching tournaments or events must never carry names or context across.
  useEffect(() => {
    setMessages([]);
    setStatus("idle");
    setErrorMessage(undefined);
  }, [scopeKey]);

  const ask = useCallback(
    async (history: ChessManagerAIMessage[], question: string) => {
      setStatus("loading");
      try {
        const answer = await responder({ question, history, context });
        const { reply, blocks } = typeof answer === "string" ? { reply: answer } : answer;
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            role: "assistant",
            content: reply,
            ...(blocks?.length ? { blocks } : {}),
          },
        ]);
        setStatus("idle");
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : undefined);
        setStatus("error");
      }
      inputRef.current?.focus();
    },
    [responder, context],
  );

  const send = (text: string) => {
    if (status === "loading") return;
    const next = [...messages, { id: nextId(), role: "user" as const, content: text }];
    setMessages(next);
    void ask(next, text);
  };

  const retry = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) void ask(messages, lastUser.content);
  };

  const newChat = () => {
    if (status === "loading") return;
    setMessages([]);
    setStatus("idle");
    setErrorMessage(undefined);
    inputRef.current?.focus();
  };

  const [toast, setToast] = useState<string | null>(null);
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setToast("Copied");
    window.setTimeout(() => setToast(null), 2000);
  };

  // Recomputed from chat state after every turn — deterministic, no extra request.
  const suggestions =
    status === "loading"
      ? []
      : isEvent
        ? getEventSuggestions({ conversationHistory: messages, tournaments: context.tournaments })
        : getContextualSuggestions({
            conversationHistory: messages,
            currentPage: context.currentPage,
          });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <ChessManagerAIButton
          className={cn(open && "invisible", adVisible && "hidden")}
          hidden={adVisible || undefined}
        />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        {isSheet && <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30" />}
        <DialogPrimitive.Content
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (!isSheet) inputRef.current?.focus();
          }}
          onInteractOutside={(event) => {
            if (!isSheet) event.preventDefault();
          }}
          className="square-ai public-ui"
        >
          <ChessManagerAIHeader
            tournamentName={isEvent ? context.eventName : context.tournamentName}
            subtitle={isEvent ? "Event & tournament assistant" : undefined}
            onNewChat={messages.length > 0 ? newChat : undefined}
          />
          <div className="sa-log">
            <ChessManagerAIWelcome />
            <ChessManagerAIMessageList
              messages={messages}
              status={status}
              errorMessage={errorMessage}
              onRetry={retry}
              onCopy={copy}
            />
          </div>
          <ChessManagerAIComposer
            ref={inputRef}
            onSend={send}
            disabled={status === "loading"}
            suggestions={suggestions}
          />
          {toast && (
            <div className="sa-toast" role="status">
              {toast}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
