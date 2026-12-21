import * as React from "react";

import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[76px] w-full rounded-md border border-separator-strong bg-surface-0 px-3 py-2 text-sm leading-[1.45] tracking-[-0.004em] shadow-[inset_0_1px_1px_oklch(0.21_0.02_264/0.02)] transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out-ui)] placeholder:text-text-placeholder focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/20 focus-visible:shadow-none aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:border-separator disabled:bg-surface-2 disabled:text-text-disabled",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
