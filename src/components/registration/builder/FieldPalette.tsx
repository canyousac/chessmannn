import { Button } from "@/components/ui/button";
import { PALETTE_GROUP_LABELS, paletteGroups, type PaletteItem } from "@/lib/registration/builder";
import { fieldIcon } from "./fieldIcons";

export interface FieldPaletteProps {
  onAdd: (type: string) => void;
  disabled?: boolean;
}

/** Grouped field palette. Reserved types are listed but not addable. */
export function FieldPalette({ onAdd, disabled = false }: FieldPaletteProps) {
  const groups = paletteGroups();
  return (
    <div className="space-y-5">
      {groups.map(({ group, items }) => (
        <section key={group} aria-labelledby={`palette-${group}`}>
          <h3
            id={`palette-${group}`}
            className="text-muted-foreground mb-2 type-caption-1 font-semibold uppercase tracking-wide"
          >
            {PALETTE_GROUP_LABELS[group]}
          </h3>
          <div className="feedback-type-grid">
            {items.map((item: PaletteItem) => {
              const Icon = fieldIcon(item.type);
              return (
                <Button
                  key={item.type}
                  type="button"
                  variant="secondary"
                  className="feedback-kind-tile"
                  disabled={disabled || item.reserved}
                  title={item.reserved ? "Available in a later phase" : `Add ${item.label}`}
                  onClick={() => onAdd(item.type)}
                >
                  <Icon className="size-5 shrink-0" />
                  <span>{item.label}</span>
                  {item.reserved ? (
                    <span className="text-muted-foreground ml-auto type-caption-2 uppercase">
                      soon
                    </span>
                  ) : null}
                </Button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
