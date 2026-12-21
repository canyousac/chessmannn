// Onboarding progress persistence. The database row (RLS: own rows only) is
// authoritative; a browser-local mirror keeps progress when the database is
// unreachable so the tour never falsely completes or loses its place.

import { supabase } from "@/integrations/supabase/client";
import { TOUR_KEY, TOUR_VERSION } from "./tour-steps";

export interface OnboardingState {
  currentStep: number;
  completed: boolean;
}

const localKey = (userId: string) => `cm.onboarding.${TOUR_KEY}.${userId}`;

function readLocal(userId: string): OnboardingState | null {
  try {
    const raw = window.localStorage.getItem(localKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    return {
      currentStep: Number(parsed.currentStep) || 0,
      completed: parsed.completed === true,
    };
  } catch {
    return null;
  }
}

function writeLocal(userId: string, state: OnboardingState) {
  try {
    window.localStorage.setItem(localKey(userId), JSON.stringify(state));
  } catch {
    /* storage unavailable: database remains the source of truth */
  }
}

// The table is not in the generated types until the migration is applied.
const table = () =>
  (supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }).from(
    "user_onboarding",
  );

export async function loadOnboarding(userId: string): Promise<OnboardingState | null> {
  const local = readLocal(userId);
  try {
    const { data, error } = await table()
      .select("current_step, completed_at")
      .eq("user_id", userId)
      .eq("tour_key", TOUR_KEY)
      .maybeSingle();
    if (error) throw error;
    if (!data) return local?.completed ? local : null;
    const row = data as { current_step: number; completed_at: string | null };
    const state = { currentStep: row.current_step, completed: row.completed_at !== null };
    writeLocal(userId, state);
    return state;
  } catch {
    return local;
  }
}

async function upsert(userId: string, currentStep: number, completed: boolean | null) {
  const row: Record<string, unknown> = {
    user_id: userId,
    tour_key: TOUR_KEY,
    tour_version: TOUR_VERSION,
    current_step: Math.max(0, Math.min(100, Math.floor(currentStep))),
  };
  if (completed !== null) row["completed_at"] = completed ? new Date().toISOString() : null;
  const { error } = await table().upsert(row as never, { onConflict: "user_id,tour_key" });
  if (error) throw error;
}

/** Persist a meaningful step change. Never marks the tour complete. */
export async function saveStep(userId: string, step: number, replay: boolean): Promise<void> {
  const prev = readLocal(userId);
  // A replay of a completed tour keeps its completion intact.
  writeLocal(userId, { currentStep: step, completed: replay ? (prev?.completed ?? false) : false });
  try {
    await upsert(userId, step, replay ? null : false);
  } catch {
    /* kept locally; retried on the next step change */
  }
}

/** Called only from the explicit Finish Tour action. */
export async function completeOnboarding(userId: string, step: number): Promise<boolean> {
  writeLocal(userId, { currentStep: step, completed: true });
  try {
    await upsert(userId, step, true);
    return true;
  } catch {
    return false;
  }
}

export const START_TOUR_EVENT = "chessmanager:start-tour";

export function requestTourReplay() {
  window.dispatchEvent(new CustomEvent(START_TOUR_EVENT));
}
