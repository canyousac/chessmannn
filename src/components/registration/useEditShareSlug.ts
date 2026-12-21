// Lets organizers rename the link of the tournament or event a registration
// form belongs to. Saves through the existing update functions (same
// validation and authorization); returns undefined for users who may not.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { useWorkspaceAccess } from "@/hooks/useWorkspaceAccess";
import { canManageEvent, canManageTournament } from "@/services/academy/workspace-capabilities";
import { updateEvent } from "@/services/events/events.functions";
import { updateTournament } from "@/services/tournament/tournaments.functions";

export interface ShareSlugTarget {
  kind: "tournament" | "event";
  id: string;
  slug: string;
}

export interface ShareSlugEditor extends ShareSlugTarget {
  save: (slug: string) => Promise<unknown>;
}

export function useEditShareSlug(
  target: ShareSlugTarget | null,
  onSaved?: (slug: string) => void,
): ShareSlugEditor | undefined {
  const { access, loading } = useWorkspaceAccess();
  const saveTournament = useServerFn(updateTournament);
  const saveEvent = useServerFn(updateEvent);
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (slug: string) => {
      if (!target) throw new Error("Nothing to update.");
      return target.kind === "tournament"
        ? saveTournament({ data: { id: target.id, patch: { slug } } })
        : saveEvent({ data: { id: target.id, patch: { slug } } });
    },
    onSuccess: (_data, slug) => {
      toast.success("Link updated");
      onSaved?.(slug);
      // The slug appears in many cached reads (lists, headers, share links).
      void qc.invalidateQueries();
    },
  });

  if (!target || !target.slug || loading) return undefined;
  const allowed =
    target.kind === "tournament"
      ? canManageTournament(access, { id: target.id, slug: target.slug })
      : canManageEvent(access, target.id);
  if (!allowed) return undefined;
  return { ...target, save: (slug) => mutation.mutateAsync(slug) };
}
