import { FilterSearchInput, FilterToolbar } from "@/components/common/filter-toolbar";
import { toastError } from "@/lib/errors/toast";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RowActions } from "@/components/common/RowActions";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ClubFormDialog } from "@/components/clubs/ClubFormDialog";
import { ClubAvatar } from "@/components/clubs/ClubAvatar";
import { ClubsTableSkeletonRows } from "@/components/clubs/ClubsSkeleton";
import { MobileClubsList } from "@/components/clubs/mobile/MobileClubsList";
import { MobileActionSheet } from "@/components/mobile/MobileSheets";
import { CenterTableFrame } from "@/components/registration/center/CenterShell";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNavigate } from "@tanstack/react-router";
import {
  createClub,
  deleteClub,
  duplicateClub,
  listClubs,
  updateClub,
} from "@/services/club/clubGroups.functions";
import type { ClubInput } from "@/services/club/clubs.schema";
import type { ClubSummary } from "@/services/club/clubs.types";

export const Route = createFileRoute("/_authenticated/clubs/")({
  head: () => ({
    meta: [
      { title: "Clubs — ChessManager" },
      {
        name: "description",
        content: "Reusable groups of players for fast tournament enrollment.",
      },
      { property: "og:title", content: "Clubs — ChessManager" },
      {
        property: "og:description",
        content: "Reusable groups of players for fast tournament enrollment.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ClubsPage,
});

function ClubsPage() {
  const qc = useQueryClient();
  const list = useServerFn(listClubs);
  const create = useServerFn(createClub);
  const update = useServerFn(updateClub);
  const remove = useServerFn(deleteClub);
  const duplicate = useServerFn(duplicateClub);

  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [openForm, setOpenForm] = useState(false);
  const [editing, setEditing] = useState<ClubSummary | null>(null);
  // Mobile-only presentation state: which club the "⋮" action sheet belongs to.
  const [actionsFor, setActionsFor] = useState<ClubSummary | null>(null);
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  useEffect(() => {
    const t = setTimeout(() => setSearch(term), 250);
    return () => clearTimeout(t);
  }, [term]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["clubs", search],
    queryFn: () => list({ data: { search: search || undefined } }),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["clubs"] });

  const createMut = useMutation({
    mutationFn: (values: ClubInput) => create({ data: values }),
    onSuccess: () => {
      invalidate();
      setOpenForm(false);
      toast.success("Club created");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const updateMut = useMutation({
    mutationFn: (v: { id: string; patch: Partial<ClubInput> }) => update({ data: v }),
    onSuccess: () => {
      invalidate();
      setEditing(null);
      setOpenForm(false);
      toast.success("Club updated");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Club deleted");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });
  const duplicateMut = useMutation({
    mutationFn: (id: string) => duplicate({ data: { id } }),
    onSuccess: () => {
      invalidate();
      toast.success("Club duplicated");
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const clubFormDialog = (
    <ClubFormDialog
      open={openForm}
      onOpenChange={(o) => {
        setOpenForm(o);
        if (!o) setEditing(null);
      }}
      initial={editing}
      submitting={createMut.isPending || updateMut.isPending}
      onSubmit={(values) => {
        if (editing) updateMut.mutate({ id: editing.id, patch: values });
        else createMut.mutate(values);
      }}
    />
  );

  // Mobile Clubs UI. Same queries, mutations, dialogs and routes as desktop.
  if (isMobile) {
    return (
      <>
        <MobileClubsList
          clubs={data ?? []}
          loading={isLoading}
          search={term}
          onSearchChange={setTerm}
          onNew={() => {
            setEditing(null);
            setOpenForm(true);
          }}
          onOpenActions={setActionsFor}
        />
        {error ? (
          <p className="mt-3 rounded-card border border-destructive/40 bg-destructive/10 p-3 type-subheadline text-destructive">
            {error instanceof Error ? error.message : "Failed to load clubs"}
          </p>
        ) : null}
        <MobileActionSheet
          open={actionsFor !== null}
          onOpenChange={(o) => {
            if (!o) setActionsFor(null);
          }}
          title={actionsFor?.name ?? "Club actions"}
          items={
            actionsFor
              ? [
                  {
                    label: "Edit",
                    onSelect: () => {
                      setEditing(actionsFor);
                      setOpenForm(true);
                    },
                  },
                  {
                    label: "Duplicate",
                    disabled: duplicateMut.isPending,
                    onSelect: () => duplicateMut.mutate(actionsFor.id),
                  },
                  {
                    label: "Delete",
                    destructive: true,
                    onSelect: () => {
                      if (confirm(`Delete club "${actionsFor.name}"?`))
                        deleteMut.mutate(actionsFor.id);
                    },
                  },
                ]
              : []
          }
        />
        {clubFormDialog}
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Clubs</h1>
          <p className="type-subheadline text-muted-foreground">
            Reusable groups of players. A player can belong to many clubs.
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setOpenForm(true);
          }}
        >
          New club
        </Button>
      </div>

      <FilterToolbar label="Club filters">
        <FilterSearchInput
          id="clubs-search"
          placeholder="Search clubs"
          value={term}
          onChange={setTerm}
        />
      </FilterToolbar>

      {error ? (
        <div className="rounded border border-destructive/40 bg-destructive/10 p-3 type-subheadline text-destructive">
          {error instanceof Error ? error.message : "Failed to load clubs"}
        </div>
      ) : null}

      <CenterTableFrame className="bg-surface-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Name</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="w-24 text-right">Players</TableHead>
              <TableHead className="w-32">Created</TableHead>
              <TableHead className="w-16 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <ClubsTableSkeletonRows />
            ) : (data ?? []).length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center type-subheadline text-muted-foreground"
                >
                  No clubs yet.
                </TableCell>
              </TableRow>
            ) : (
              (data ?? []).map((l) => (
                <TableRow
                  key={l.id}
                  tabIndex={0}
                  className="cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  onClick={() => void navigate({ to: "/clubs/$id", params: { id: l.id } })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      void navigate({ to: "/clubs/$id", params: { id: l.id } });
                    }
                  }}
                >
                  <TableCell className="max-w-0 py-3">
                    <span className="flex min-w-0 items-center gap-3">
                      {l.logo_url ? (
                        <img
                          src={l.logo_url}
                          alt={`${l.name} logo`}
                          className="size-9 shrink-0 rounded-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <ClubAvatar clubId={l.id} name={l.name} size={36} />
                      )}
                      <Link
                        to="/clubs/$id"
                        params={{ id: l.id }}
                        title={l.name}
                        className="cursor-pointer truncate rounded font-medium underline-offset-4 hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {l.name}
                      </Link>
                    </span>
                  </TableCell>
                  <TableCell className="type-subheadline text-muted-foreground">
                    {l.description ?? "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.player_count}</TableCell>
                  <TableCell className="type-subheadline text-muted-foreground">
                    {new Date(l.created_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    <RowActions label={`Actions for ${l.name}`}>
                      <DropdownMenuItem
                        onSelect={() => {
                          setEditing(l);
                          setOpenForm(true);
                        }}
                      >
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={duplicateMut.isPending}
                        onSelect={() => duplicateMut.mutate(l.id)}
                      >
                        Duplicate
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onSelect={() => {
                          if (confirm(`Delete club "${l.name}"?`)) deleteMut.mutate(l.id);
                        }}
                      >
                        Delete
                      </DropdownMenuItem>
                    </RowActions>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CenterTableFrame>

      {clubFormDialog}
    </div>
  );
}
