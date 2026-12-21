// Compact category / sections strip directly under the event metadata:
// an accent category pill on the left, real event facts on the right, closed by
// a hairline divider. Presentation only.

export interface EventMetaRowProps {
  category: string;
  facts: readonly string[];
}

export function EventMetaRow({ category, facts }: EventMetaRowProps) {
  return (
    <div className="border-hairline flex min-w-0 items-center justify-between gap-3 border-b pb-3">
      <span className="bg-bg-accent text-text-accent shrink-0 rounded-full px-2.5 py-1 text-xs font-medium">
        {category}
      </span>
      {facts.length > 0 ? (
        <p className="text-text-secondary min-w-0 truncate text-xs">{facts.join(" · ")}</p>
      ) : null}
    </div>
  );
}
