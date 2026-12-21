// Collapsible "Terms & Conditions". Rendered only when the organizer has
// actually configured rules — no invented legal text.

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { EventMarkdown } from "@/lib/markdown/eventMarkdown";

export function EventTerms({ terms }: { terms?: string | null }) {
  const [open, setOpen] = useState(false);
  const text = terms?.trim() ?? "";
  if (!text) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border p-4">
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 text-left">
        <h2 className="text-base font-medium">Terms &amp; Conditions</h2>
        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <EventMarkdown source={text} className="text-foreground/90 mt-3 text-[15px] leading-7" />
      </CollapsibleContent>
    </Collapsible>
  );
}
