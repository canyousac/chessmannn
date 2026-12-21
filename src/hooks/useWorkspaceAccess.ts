/**
 * The caller's own workspace access, used by the canonical Tournaments/Events
 * pages to decide which controls to render.
 *
 * One cached query for the whole workspace (never one per row), reusing the
 * existing Arbiter workspace read. Staff get an empty tournament list and keep
 * their organization-wide scope.
 */

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo } from "react";

import { getMyOrbiterWorkspace } from "@/services/academy/orbiter-workspace.functions";
import {
  EMPTY_WORKSPACE_ACCESS,
  type WorkspaceAccessView,
} from "@/services/academy/workspace-capabilities";

export function useWorkspaceAccess(): { access: WorkspaceAccessView; loading: boolean } {
  const load = useServerFn(getMyOrbiterWorkspace);
  const query = useQuery({
    queryKey: ["orbiter-workspace"],
    queryFn: () => load({ data: undefined }),
    staleTime: 30_000,
  });

  const access = useMemo<WorkspaceAccessView>(() => {
    const data = query.data;
    if (!data) return EMPTY_WORKSPACE_ACCESS;
    return {
      role: data.role,
      tournaments: data.tournaments.map((t) => ({
        id: t.id,
        slug: t.slug,
        eventId: t.eventId ?? null,
        permissions: t.permissions,
      })),
      eventIds: data.eventIds,
      assignedTournaments: data.assignedTournaments ?? [],
      assignedEventIds: data.assignedEventIds ?? [],
    };
  }, [query.data]);

  return { access, loading: query.isPending };
}
