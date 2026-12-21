// Persistence for the first-time welcome flow. Reuses the existing
// user_onboarding table (RLS: own rows only) under its own key, so no
// migration is needed. The persona is stored in the user's own auth metadata
// as a preference; nothing reads it for authorization.

import { supabase } from "@/integrations/supabase/client";
import { TOUR_KEY } from "./tour-steps";
import {
  FIRST_RUN_KEY,
  FIRST_RUN_VERSION,
  FIRST_RUN_REPLAY_VERSION,
  isPersona,
  type Persona,
  type SetupIntent,
} from "./first-run";

export interface FirstRunState {
  step: number;
  completed: boolean;
  persona: Persona | null;
  intent: SetupIntent | null;
  workspaceTourSeen: boolean;
  replayRequested: boolean;
}

const localKey = (userId: string) => `cm.onboarding.${FIRST_RUN_KEY}.${userId}`;

type Local = Pick<FirstRunState, "step" | "completed" | "persona" | "intent">;

function readLocal(userId: string): Local | null {
  try {
    const raw = window.localStorage.getItem(localKey(userId));
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Local>;
    return {
      step: Number(p.step) || 0,
      completed: p.completed === true,
      persona: isPersona(p.persona) ? p.persona : null,
      intent: typeof p.intent === "string" ? (p.intent as SetupIntent) : null,
    };
  } catch {
    return null;
  }
}

function writeLocal(userId: string, state: Local) {
  try {
    window.localStorage.setItem(localKey(userId), JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

const table = () =>
  (supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }).from(
    "user_onboarding",
  );

export async function loadFirstRun(userId: string): Promise<FirstRunState> {
  const local = readLocal(userId);
  const { data: userData } = await supabase.auth.getUser();
  const metaPersona = (userData.user?.user_metadata as { cm_persona?: unknown } | undefined)
    ?.cm_persona;
  const persona = isPersona(metaPersona) ? metaPersona : (local?.persona ?? null);
  try {
    const { data, error } = await table()
      .select("tour_key, tour_version, current_step, completed_at")
      .eq("user_id", userId)
      .in("tour_key", [FIRST_RUN_KEY, TOUR_KEY]);
    if (error) throw error;
    const rows = (data ?? []) as {
      tour_key: string;
      tour_version: number;
      current_step: number;
      completed_at: string | null;
    }[];
    const first = rows.find((r) => r.tour_key === FIRST_RUN_KEY);
    const replayRequested = first?.tour_version === FIRST_RUN_REPLAY_VERSION && !first.completed_at;
    return {
      step: first?.current_step ?? local?.step ?? 0,
      // A server-side replay request overrides a stale local "completed".
      completed: replayRequested
        ? false
        : Boolean(first?.completed_at) || local?.completed === true,
      replayRequested,
      persona,
      intent: local?.intent ?? null,
      workspaceTourSeen: rows.some((r) => r.tour_key === TOUR_KEY),
    };
  } catch {
    // Database unreachable: never force the flow on someone we can't classify.
    return {
      step: local?.step ?? 0,
      completed: local ? local.completed : true,
      persona,
      intent: local?.intent ?? null,
      workspaceTourSeen: false,
      replayRequested: false,
    };
  }
}

export async function saveFirstRun(userId: string, state: Local): Promise<void> {
  writeLocal(userId, state);
  const progress = {
    current_step: Math.max(0, Math.min(100, Math.floor(state.step))),
    completed_at: state.completed ? new Date().toISOString() : null,
  };
  try {
    // Update in place so a replay marker (tour_version) survives step saves.
    const { data, error } = await table()
      .update(progress as never)
      .eq("user_id", userId)
      .eq("tour_key", FIRST_RUN_KEY)
      .select("id");
    if (error) throw error;
    if (!data || data.length === 0) {
      await table().insert({
        user_id: userId,
        tour_key: FIRST_RUN_KEY,
        tour_version: FIRST_RUN_VERSION,
        ...progress,
      } as never);
    }
  } catch {
    /* kept locally */
  }
}

/**
 * Replay the first-time welcome flow: resets only the caller's own first_run
 * progress row (RLS: own rows) and its local mirror. Persona, theme, roles,
 * memberships and all workspace data are untouched. Throws on failure.
 */
export async function resetFirstRun(userId: string): Promise<void> {
  const { error } = await table().upsert(
    {
      user_id: userId,
      tour_key: FIRST_RUN_KEY,
      tour_version: FIRST_RUN_REPLAY_VERSION,
      current_step: 0,
      completed_at: null,
    } as never,
    { onConflict: "user_id,tour_key" },
  );
  if (error) throw error;
  writeLocal(userId, { step: 0, completed: false, persona: null, intent: null });
}

export async function savePersona(persona: Persona): Promise<void> {
  try {
    await supabase.auth.updateUser({ data: { cm_persona: persona } });
  } catch {
    /* preference only */
  }
}
