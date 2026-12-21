import { forwardRef, type ComponentPropsWithoutRef } from "react";

import { SquareAiLogo } from "./SquareAiLogo";
import { cn } from "@/lib/utils";

/** Floating pill trigger, bottom-right. */
export const ChessManagerAIButton = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<"button">
>(function ChessManagerAIButton({ className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label="Ask Square AI"
      className={cn("square-ai-fab no-print", className)}
      {...props}
    >
      <SquareAiLogo round className="size-12" />
    </button>
  );
});
