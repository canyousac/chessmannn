import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { avatarBySlug } from "@/lib/avatars/player-avatar";

/** Only disclose the assigned avatar for the holder of a valid status token. */
export async function resolveRegistrationAvatar(token: string): Promise<string | null> {
  if (token.length < 24 || token.length > 64) return null;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("registrations")
    .select("player_id")
    .eq("public_token", token)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not load the registration avatar.");
  if (!data?.player_id) return null;
  const { data: player, error: playerError } = await supabase
    .from("players")
    .select("avatar_slug")
    .eq("id", data.player_id)
    .maybeSingle();
  if (playerError) throw new Error("Could not load the player avatar.");
  return avatarBySlug(player?.avatar_slug)?.slug ?? null;
}
