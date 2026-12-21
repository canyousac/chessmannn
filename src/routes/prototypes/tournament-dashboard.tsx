// Isolated prototype surface for the Tournament Dashboard design exploration
// (Design Phase Step 5). Nothing in production imports from this route, and the
// route calls no server functions and reads no real data.

import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { Picker } from "@/components/prototypes/tournament-dashboard/Picker";
import { ConceptCommand } from "@/components/prototypes/tournament-dashboard/ConceptCommand";
import { ConceptOverview } from "@/components/prototypes/tournament-dashboard/ConceptOverview";
import { ConceptDense } from "@/components/prototypes/tournament-dashboard/ConceptDense";
import {
  PROTOTYPE_STATES,
  getSnapshot,
  type PrototypeState,
} from "@/components/prototypes/tournament-dashboard/data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/prototypes/tournament-dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard concepts — ChessManager prototypes" },
      {
        name: "description",
        content:
          "Isolated design exploration comparing three tournament dashboard information architectures.",
      },
      { property: "og:title", content: "Dashboard concepts — ChessManager prototypes" },
      {
        property: "og:description",
        content: "Three tournament dashboard compositions compared across tournament states.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PrototypeHarness,
});

const CONCEPTS = [
  { label: "Command", render: ConceptCommand },
  { label: "Overview", render: ConceptOverview },
  { label: "Dense", render: ConceptDense },
] as const;

function PrototypeHarness() {
  const [variant, setVariant] = useState(0);
  const [state, setState] = useState<PrototypeState>("running");
  const [mobile, setMobile] = useState(false);

  const snapshot = getSnapshot(state);
  const Concept = CONCEPTS[variant]!.render;

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Harness controls (not part of the design being judged) */}
      <div className="border-b border-border bg-muted/40 px-4 py-2">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2">
          <span className="type-label text-muted-foreground">Tournament state</span>
          <div className="flex flex-wrap gap-1">
            {PROTOTYPE_STATES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setState(s.value)}
                aria-pressed={state === s.value}
                className={cn(
                  "min-h-9 rounded-sm border border-border px-2.5 type-label",
                  state === s.value
                    ? "bg-foreground text-background"
                    : "bg-background hover:bg-accent",
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setMobile((m) => !m)}
            aria-pressed={mobile}
            className="ml-auto min-h-9 rounded-sm border border-border bg-background px-2.5 type-label hover:bg-accent"
          >
            {mobile ? "Desktop view" : "Mobile view (390px)"}
          </button>
        </div>
      </div>

      <div
        className={cn(
          "@container px-4 py-4 pb-28",
          mobile ? "mx-auto max-w-[390px]" : "mx-auto max-w-[1400px]",
        )}
      >
        {/* key remounts the concept on switch so nothing carries over */}
        <Concept key={`${variant}-${state}`} snapshot={snapshot} />
      </div>

      <Picker
        labels={CONCEPTS.map((c) => c.label)}
        current={variant}
        onChange={(i) => setVariant(i)}
      />
    </div>
  );
}
