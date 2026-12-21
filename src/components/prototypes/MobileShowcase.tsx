// Internal showcase block: the MOBILE composition of existing ChessManager
// content, using the real shared primitives.
//
// Presentation only. Nothing here fetches data, mutates state or introduces a
// workflow — it demonstrates how the same header, toolbar, list, table, tabs,
// dialog and menu are composed at phone widths.

import { useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronRight,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { MobileList, MobileListRow } from "@/components/common/MobileList";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { StatusBadge } from "@/components/common/StatusBadge";

const PLAYERS = [
  { id: "1", name: "Anand Kulkarni", rating: 2187, club: "Pune Chess Club", status: "approved" },
  { id: "2", name: "Meera Raghavan", rating: 1943, club: "Deccan Gymkhana", status: "pending" },
  { id: "3", name: "Ishaan Verma", rating: 1712, club: "Kothrud Knights", status: "paid" },
  { id: "4", name: "Tara Menon", rating: 1580, club: "Baner Academy", status: "waitlisted" },
] as const;

const PAIRINGS = [
  { board: 1, white: "Anand Kulkarni", black: "Meera Raghavan", result: "1–0" },
  { board: 2, white: "Ishaan Verma", black: "Tara Menon", result: "½–½" },
  { board: 3, white: "Rohit Sharma", black: "Nikhil Rao", result: "—" },
] as const;

export function MobileShowcase() {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <section className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-base font-semibold tracking-[-0.011em]">Mobile composition</h2>
        <p className="text-text-secondary max-w-2xl text-sm leading-relaxed">
          The same screens, composed for a phone: title first, one primary action, stacked toolbar
          rows, edge-to-edge grouped lists with hairlines instead of a card per record, and dense
          rows that stay operable one-handed.
        </p>
      </header>

      {/* The phone frame keeps this composition honest inside a wide page. */}
      <div className="border-separator bg-window mx-auto w-full max-w-[390px] overflow-hidden rounded-[20px] border">
        <div className="mobile-page">
          {/* Page header: hierarchy, then context, then actions. */}
          <header className="mobile-header">
            <div className="min-w-0 space-y-0.5">
              <p className="mobile-eyebrow">Pune Open 2026</p>
              <h3 className="mobile-title truncate">Registrations</h3>
              <p className="mobile-meta-text">128 of 140 seats · round 7 · 12 pending</p>
            </div>
            <div className="flex items-center gap-2">
              <Button className="flex-1 sm:flex-none">Approve next</Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More actions">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Registrations</DropdownMenuLabel>
                  <DropdownMenuItem>
                    <Check /> Bulk approve
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <CalendarDays /> Export CSV
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-text-danger">Reject selected</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* Toolbar: search on its own row, filters beside a compact select. */}
          <div className="mobile-toolbar">
            <div className="relative">
              <Search className="text-text-tertiary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input placeholder="Search players" className="pl-9" />
            </div>
            <div className="flex items-center gap-2">
              <Select defaultValue="all">
                <SelectTrigger className="flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" className="shrink-0">
                <SlidersHorizontal /> Filters
                <Badge variant="secondary">2</Badge>
              </Button>
            </div>
          </div>

          {/* Tabs: full-width scrollable segmented track, touch-sized. */}
          <Tabs defaultValue="players">
            <TabsList>
              <TabsTrigger value="players">Players</TabsTrigger>
              <TabsTrigger value="pairings">Pairings</TabsTrigger>
              <TabsTrigger value="standings">Standings</TabsTrigger>
              <TabsTrigger value="payments">Payments</TabsTrigger>
            </TabsList>

            {/* List adaptation: grouped rows, primary name dominant. */}
            <TabsContent value="players" className="space-y-4">
              <MobileList label="Pending review">
                {PLAYERS.map((p) => (
                  <MobileListRow
                    key={p.id}
                    leading={<Checkbox aria-label={`Select ${p.name}`} />}
                    primary={p.name}
                    secondary={`${p.club} · ${p.rating}`}
                    status={<StatusBadge domain="registration" status={p.status} />}
                    trailing={<ChevronRight className="text-text-tertiary size-4" />}
                  />
                ))}
              </MobileList>

              {/* Table adaptation: intrinsically tabular data keeps its
                  columns but sheds chrome and stays readable at 320px. */}
              <MobileList label="Round 7 · results">
                {PAIRINGS.map((p) => (
                  <MobileListRow
                    key={p.board}
                    leading={
                      <span className="bg-control text-text-secondary grid size-7 place-items-center rounded-md text-[0.75rem] font-semibold tabular-nums">
                        {p.board}
                      </span>
                    }
                    primary={p.white}
                    secondary={`vs ${p.black}`}
                    trailing={<span className="type-numeric">{p.result}</span>}
                  />
                ))}
              </MobileList>
            </TabsContent>

            {/* Form rhythm: one column, labels above, comfortable fields. */}
            <TabsContent value="pairings" className="space-y-4">
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="mob-name">Full name</Label>
                  <Input id="mob-name" defaultValue="Meera Raghavan" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mob-club">Club</Label>
                  <Input id="mob-club" placeholder="Optional" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mob-note">Arbiter note</Label>
                  <Textarea id="mob-note" placeholder="Visible to organizers only" />
                  <p className="mobile-meta-text">Stored with the registration timeline.</p>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="standings">
              <p className="text-text-secondary text-sm">
                Standings keep rank, name and score first on a phone; tiebreaks expand per row.
              </p>
            </TabsContent>
            <TabsContent value="payments">
              <p className="text-text-secondary text-sm">
                Payment rows show amount and method as metadata under the player name.
              </p>
            </TabsContent>
          </Tabs>

          {/* Thumb-zone action bar: one primary, one secondary. */}
          <div className="mobile-action-bar">
            <Button variant="outline" className="flex-1">
              Select
            </Button>
            <Button className="flex-1" onClick={() => setSheetOpen(true)}>
              Review 12
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setSheetOpen(true)}>
          Open mobile sheet
        </Button>
      </div>

      <ResponsiveDialog
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Review registration"
        description="Bottom sheet under 640px: title, description, content, then actions in the thumb zone."
      >
        <div className="space-y-4">
          <MobileList label="Player">
            <MobileListRow primary="Meera Raghavan" secondary="Deccan Gymkhana · 1943" />
            <MobileListRow primary="meera@example.com" secondary="+91 98765 43210" />
          </MobileList>
          <div className="space-y-1.5">
            <Label htmlFor="mob-sheet-note">Note</Label>
            <Textarea id="mob-sheet-note" placeholder="Optional" />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setSheetOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => setSheetOpen(false)}>Approve</Button>
          </div>
        </div>
      </ResponsiveDialog>
    </section>
  );
}
