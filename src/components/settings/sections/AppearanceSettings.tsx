import { Check, Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme, type ThemePreference } from "@/hooks/useTheme";
import { SettingsSectionHeader } from "../primitives";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PERSONAS, isPersona, type Persona } from "@/lib/onboarding/first-run";
import { savePersona } from "@/lib/onboarding/first-run-store";

const OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/** Theme selection on ChessManager's existing `useTheme` implementation. */
export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Appearance"
        description="Customize how ChessManager looks on this device."
      />
      <div>
        <h3 className="mb-3 type-subheadline font-medium">Theme</h3>
        <div className="overflow-hidden rounded-2xl border bg-card">
          {OPTIONS.map((opt, i) => {
            const Icon = opt.icon;
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setTheme(opt.value)}
                className={cn(
                  "flex w-full items-center gap-3 px-4 py-3 text-left type-subheadline transition-colors",
                  i > 0 && "border-t",
                  active ? "bg-muted/60 text-foreground" : "text-foreground hover:bg-muted/40",
                )}
              >
                <Icon className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1">{opt.label}</span>
                {active && <Check className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
        <p className="mt-2 type-caption-1 text-muted-foreground">
          Language and display preferences are coming soon.
        </p>
      </div>
      <PersonaSetting />
    </div>
  );
}

/** Personalization only — never changes access or permissions. */
function PersonaSetting() {
  const [persona, setPersona] = useState<Persona | null>(null);
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      const value = (data.user?.user_metadata as { cm_persona?: unknown } | undefined)?.cm_persona;
      if (isPersona(value)) setPersona(value);
    });
  }, []);
  return (
    <div>
      <label htmlFor="persona-setting" className="mb-3 block type-subheadline font-medium">
        Which best describes you?
      </label>
      <select
        id="persona-setting"
        value={persona ?? ""}
        onChange={(e) => {
          const next = e.target.value;
          if (!isPersona(next)) return;
          setPersona(next);
          void savePersona(next);
        }}
        className="w-full rounded-xl border bg-card px-3 py-2.5 type-subheadline"
      >
        <option value="" disabled>
          Choose one
        </option>
        {PERSONAS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <p className="mt-2 type-caption-1 text-muted-foreground">
        Used to personalize ChessManager. It doesn't change what you can access.
      </p>
    </div>
  );
}
