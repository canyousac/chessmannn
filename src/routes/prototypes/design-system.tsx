// Temporary internal showcase for the global visual system (Apple-inspired
// refinement pass). It renders REAL ChessManager primitives — no mock
// components, no fake screens — so the tokens and shared UI can be judged
// exactly as production renders them. The route calls no server functions,
// reads no real data, and nothing in the product imports from it.

import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { MoreHorizontal, Pencil, Search, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { navTabCountClass } from "@/components/ui/tab-styles";
import {
  SegmentedTabsList,
  SegmentedTabsTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { StatusBadge } from "@/components/common/StatusBadge";
import { MobileShowcase } from "@/components/prototypes/MobileShowcase";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/prototypes/design-system")({
  head: () => ({
    meta: [
      { title: "Visual system showcase — ChessManager prototypes" },
      {
        name: "description",
        content:
          "Internal showcase of ChessManager typography, controls, status, tables and surfaces after the global visual refinement pass.",
      },
      { property: "og:title", content: "Visual system showcase — ChessManager prototypes" },
      {
        property: "og:description",
        content:
          "Real ChessManager primitives rendered together to review typography, controls, status, tables and surfaces.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DesignSystemShowcase,
});

const ROSTER = [
  { id: "1", name: "Anand Kulkarni", rating: 2187, club: "Pune Chess Club", status: "approved" },
  { id: "2", name: "Meera Raghavan", rating: 1943, club: "Deccan Gymkhana", status: "pending" },
  { id: "3", name: "Ishaan Verma", rating: 1712, club: "Kothrud Knights", status: "paid" },
  { id: "4", name: "Tara Menon", rating: 1580, club: "Baner Academy", status: "rejected" },
  { id: "5", name: "Rohit Sharma", rating: 1466, club: "Aundh Rooks", status: "waitlisted" },
] as const;

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-base font-semibold tracking-[-0.011em]">{title}</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">{note}</p>
      </header>
      {children}
    </section>
  );
}

function DesignSystemShowcase() {
  const [dark, setDark] = useState(false);
  const [width, setWidth] = useState<"mobile" | "tablet" | "desktop">("desktop");
  const [selected, setSelected] = useState<string[]>(["2"]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const had = root.classList.contains("dark");
    root.classList.toggle("dark", dark);
    return () => {
      root.classList.toggle("dark", had);
    };
  }, [dark]);

  const frame =
    width === "mobile" ? "max-w-[390px]" : width === "tablet" ? "max-w-[820px]" : "max-w-[1200px]";

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Harness controls — not part of the design under review. */}
      <div className="sticky top-0 z-20 border-b border-separator bg-surface-0/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-3 px-4 py-2.5">
          <span className="type-label text-text-muted">Showcase</span>
          <div className="flex items-center gap-1">
            {(["mobile", "tablet", "desktop"] as const).map((w) => (
              <Button
                key={w}
                size="sm"
                variant={width === w ? "secondary" : "ghost"}
                onClick={() => setWidth(w)}
              >
                {w}
              </Button>
            ))}
          </div>
          <Separator orientation="vertical" className="h-5 bg-separator" />
          <div className="flex items-center gap-2">
            <Switch id="dark" checked={dark} onCheckedChange={setDark} />
            <Label htmlFor="dark" className="text-sm text-text-secondary">
              Dark mode
            </Label>
          </div>
        </div>
      </div>

      <div className={cn("mx-auto space-y-12 px-4 py-8 sm:px-6", frame)}>
        <header className="space-y-2">
          <p className="type-label text-text-muted">Internal · visual system</p>
          <h1 className="text-2xl font-semibold tracking-[-0.019em] sm:text-3xl">
            ChessManager visual language
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">
            Real primitives, real status mapping, real dialogs. Calm surfaces, hairline separators,
            quiet controls and dense operational tables — the chrome recedes so tournament data
            reads first.
          </p>
        </header>

        <MobileShowcase />

        <Section
          title="Typography"
          note="One system stack, optical tracking that tightens as size grows, and tabular numerals everywhere numbers are compared."
        >
          <div className="space-y-3 rounded-xl border border-separator bg-surface-1 p-5">
            <p className="text-3xl font-semibold tracking-[-0.021em]">Round 7 pairings</p>
            <p className="text-xl font-semibold tracking-[-0.016em]">Round 7 pairings</p>
            <p className="text-base font-medium tracking-[-0.011em]">Round 7 pairings</p>
            <p className="text-sm leading-relaxed text-text-secondary">
              Body copy stays at a comfortable measure with relaxed leading, so long organizer
              instructions remain readable at a glance.
            </p>
            <p className="type-label text-text-muted">Section label</p>
            <p className="font-mono text-sm">1 · 2187 &nbsp; 2 · 1943 &nbsp; 3 · 1712</p>
          </div>
        </Section>

        <Section
          title="Controls"
          note="Primary is the only filled action on screen. Secondary and ghost recede; every control presses in by a hair and honours reduced motion."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button>Create tournament</Button>
            <Button variant="secondary">Import players</Button>
            <Button variant="outline">Export CSV</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="destructive">Delete</Button>
            <Button variant="link">Learn more</Button>
            <Button size="sm">Small</Button>
            <Button size="icon" variant="outline" aria-label="More actions">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
            <Button disabled>Disabled</Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="search">Search participants</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                />
                <Input id="search" placeholder="Name, club or rating" className="pl-9" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pairing">Pairing system</Label>
              <Select defaultValue="dutch">
                <SelectTrigger id="pairing">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dutch">Dutch Swiss</SelectItem>
                  <SelectItem value="rr">Round robin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="notes">Organizer notes</Label>
              <Textarea id="notes" placeholder="Visible to organizers only" />
            </div>
          </div>
        </Section>

        <Section
          title="Status"
          note="Colour never carries meaning alone: every status ships label plus tone from the shared domain mapping. Live states get a static dot, never a pulse."
        >
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge domain="tournament" status="draft" />
            <StatusBadge domain="tournament" status="running" />
            <StatusBadge domain="tournament" status="completed" />
            <StatusBadge domain="registration" status="approved" />
            <StatusBadge domain="registration" status="pending" />
            <StatusBadge domain="payment" status="approved" />
            <StatusBadge domain="payment" status="rejected" />
            <Badge>Default</Badge>
            <Badge variant="secondary">Secondary</Badge>
            <Badge variant="outline">Outline</Badge>
            <Badge variant="destructive">Destructive</Badge>
          </div>
        </Section>

        <Section
          title="Navigation & tabs"
          note="One global tab language: quiet text tabs on a hairline baseline with a single 2px indicator. Every product area — event, tournament, registration center, public results — uses this exact primitive; only labels, counts and selection differ. Segmented controls stay a separate pattern for mode selection inside a view."
        >
          <div className="space-y-8">
            <div className="space-y-2">
              <p className="type-label text-text-muted">Event tabs (4)</p>
              <Tabs defaultValue="tournaments">
                <TabsList>
                  <TabsTrigger value="tournaments">Tournaments</TabsTrigger>
                  <TabsTrigger value="players">Players</TabsTrigger>
                  <TabsTrigger value="branding">Branding</TabsTrigger>
                  <TabsTrigger value="reports">Reports</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div className="space-y-2">
              <p className="type-label text-text-muted">
                Tournament tabs (5), with count, icon and a disabled tab
              </p>
              <Tabs defaultValue="players">
                <TabsList>
                  <TabsTrigger value="players">
                    <UserPlus aria-hidden />
                    Players
                    <span className={navTabCountClass}>4</span>
                  </TabsTrigger>
                  <TabsTrigger value="rounds">Rounds</TabsTrigger>
                  <TabsTrigger value="standings">Standings</TabsTrigger>
                  <TabsTrigger value="playoff">Playoff</TabsTrigger>
                  <TabsTrigger value="final-results" disabled>
                    Final results
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <p className="type-metadata text-text-muted">
                Tab through the row to check focus; hover and press to check the contrast steps.
              </p>
            </div>

            <div className="space-y-2">
              <p className="type-label text-text-muted">
                Mobile overflow — the row stays on one line and scrolls horizontally
              </p>
              <div className="max-w-[320px] overflow-hidden rounded-lg border border-hairline p-3">
                <Tabs defaultValue="players">
                  <TabsList>
                    <TabsTrigger value="players">Players</TabsTrigger>
                    <TabsTrigger value="rounds">Rounds</TabsTrigger>
                    <TabsTrigger value="standings">Standings</TabsTrigger>
                    <TabsTrigger value="playoff">Playoff</TabsTrigger>
                    <TabsTrigger value="final">Final results</TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
            </div>

            <div className="space-y-2">
              <p className="type-label text-text-muted">Tabs vs segmented control</p>
              <div className="flex flex-wrap items-end gap-8">
                <Tabs defaultValue="a">
                  <TabsList className="w-auto">
                    <TabsTrigger value="a">Standings</TabsTrigger>
                    <TabsTrigger value="b">Cross table</TabsTrigger>
                  </TabsList>
                </Tabs>
                <Tabs defaultValue="a">
                  <SegmentedTabsList>
                    <SegmentedTabsTrigger value="a">Standings</SegmentedTabsTrigger>
                    <SegmentedTabsTrigger value="b">Cross table</SegmentedTabsTrigger>
                  </SegmentedTabsList>
                </Tabs>
              </div>
              <p className="type-metadata text-text-muted">
                Navigation tabs switch sibling views; the segmented control selects a mode inside
                one view. Shared typography, colour and focus — deliberately different shape.
              </p>
            </div>
          </div>
        </Section>

        <Section
          title="Toolbar, tabs and table"
          note="Operational density: hairline rows, transparent header, tabular figures and a hover tint light enough to scan two hundred rows."
        >
          <Tabs defaultValue="all">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="pending">Pending</TabsTrigger>
                <TabsTrigger value="approved">Approved</TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2">
                <span aria-live="polite" className="text-sm text-text-secondary">
                  {ROSTER.length} participants · {selected.length} selected
                </span>
                <Button size="sm" variant="secondary">
                  <UserPlus className="mr-1.5 h-4 w-4" />
                  Add
                </Button>
              </div>
            </div>

            <TabsContent value="all">
              <div className="overflow-hidden rounded-xl border border-separator bg-surface-1">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10" />
                      <TableHead>Player</TableHead>
                      <TableHead className="hidden sm:table-cell">Club</TableHead>
                      <TableHead className="text-right">Rating</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ROSTER.map((row) => {
                      const checked = selected.includes(row.id);
                      return (
                        <TableRow key={row.id} data-state={checked ? "selected" : undefined}>
                          <TableCell>
                            <Checkbox
                              checked={checked}
                              aria-label={`Select ${row.name}`}
                              onCheckedChange={(v) =>
                                setSelected((prev) =>
                                  v ? [...prev, row.id] : prev.filter((id) => id !== row.id),
                                )
                              }
                            />
                          </TableCell>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell className="hidden text-text-secondary sm:table-cell">
                            {row.club}
                          </TableCell>
                          <TableCell className="text-right">{row.rating}</TableCell>
                          <TableCell>
                            <StatusBadge domain="registration" status={row.status} />
                          </TableCell>
                          <TableCell>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Actions for ${row.name}`}
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuLabel>Participant</DropdownMenuLabel>
                                <DropdownMenuItem>
                                  <Pencil />
                                  Edit details
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-text-danger"
                                  onSelect={() => setConfirmOpen(true)}
                                >
                                  <Trash2 />
                                  Remove
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
            <TabsContent value="pending">
              <p className="text-sm text-text-secondary">Same table, filtered tab.</p>
            </TabsContent>
            <TabsContent value="approved">
              <p className="text-sm text-text-secondary">Same table, filtered tab.</p>
            </TabsContent>
          </Tabs>
        </Section>

        <Section
          title="Surfaces and depth"
          note="Four levels only: plain, grouped, bordered and elevated. Shadows appear when something genuinely floats, never as decoration."
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Bordered card</CardTitle>
                <CardDescription>Hairline edge, no shadow.</CardDescription>
              </CardHeader>
              <CardContent className="text-sm text-text-secondary">
                Default grouping for panels inside a page.
              </CardContent>
            </Card>
            <div className="rounded-xl bg-surface-2 p-5">
              <p className="font-medium">Grouped surface</p>
              <p className="mt-1 text-sm text-text-secondary">
                Recessed background for supporting content.
              </p>
            </div>
            <div className="rounded-xl border border-separator bg-surface-0 p-5 shadow-elevation-md">
              <p className="font-medium">Elevated surface</p>
              <p className="mt-1 text-sm text-text-secondary">Reserved for floating material.</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-separator bg-surface-1 p-5">
              <p className="type-label text-text-muted">Progress and counters</p>
              <Progress value={64} />
              <p className="text-sm text-text-secondary">Round 7 of 11 · 64% results entered</p>
            </div>
            <div className="space-y-3 rounded-xl border border-separator bg-surface-1 p-5">
              <p className="type-label text-text-muted">Loading</p>
              {loading ? (
                <div className="space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-4 w-3/4" />
                </div>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setLoading(true)}>
                  Show skeleton
                </Button>
              )}
            </div>
          </div>
        </Section>

        <Section
          title="Overlays and feedback"
          note="One overlay language: dimmed, lightly blurred backdrop; dialog on desktop and bottom sheet under 640px, driven by the existing ResponsiveDialog."
        >
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setSheetOpen(true)}>
              Open dialog / sheet
            </Button>
            <Button variant="outline" onClick={() => setConfirmOpen(true)}>
              Open confirm
            </Button>
            <Button variant="ghost" onClick={() => toast.success("Round 7 published")}>
              Show toast
            </Button>
          </div>

          <ResponsiveDialog
            open={sheetOpen}
            onOpenChange={setSheetOpen}
            title="Edit participant"
            description="Dialog on desktop, bottom sheet on mobile — same content, same focus order."
          >
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="showcase-name">Full name</Label>
                <Input id="showcase-name" defaultValue="Meera Raghavan" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="showcase-club">Club</Label>
                <Input id="showcase-club" defaultValue="Deccan Gymkhana" />
              </div>
              <div className="flex flex-col-reverse gap-2 pb-1 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setSheetOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={() => setSheetOpen(false)}>Save</Button>
              </div>
            </div>
          </ResponsiveDialog>

          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Remove participant?"
            description="This showcase confirm performs no action."
            confirmLabel="Remove"
            tone="destructive"
            onConfirm={() => setConfirmOpen(false)}
          />
        </Section>

        <Section
          title="Surface ladder"
          note="Seven deliberate steps, each one perceptible but never loud: window, primary content, secondary, grouped, elevated, control and field. Light mode tints the window so white content reads as a surface; dark mode is built independently from near-black upward."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Window", "bg-window"],
              ["Content", "bg-surface-0"],
              ["Secondary", "bg-surface-1"],
              ["Grouped", "bg-surface-2"],
              ["Elevated", "bg-surface-elevated shadow-elevation-md"],
              ["Control", "bg-control"],
              ["Control hover", "bg-control-hover"],
              ["Control pressed", "bg-control-pressed"],
            ].map(([label, surface]) => (
              <div
                key={label}
                className={cn(
                  "flex h-20 flex-col justify-end rounded-[12px] border border-separator p-3",
                  surface,
                )}
              >
                <span className="type-metadata">{label}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section
          title="Text ladder"
          note="Hierarchy comes from size, weight and one of five text colours — never from extra hues. Status colour is reserved for status."
        >
          <div className="inset-list divide-hairline">
            <p className="type-page-title p-4">Round 7 pairings</p>
            <p className="type-section-title p-4">Section title</p>
            <p className="type-subsection-title p-4">Subsection title</p>
            <p className="p-4 text-sm">Body — primary text for content the operator reads.</p>
            <p className="type-secondary-body p-4">Secondary body — supporting explanation.</p>
            <p className="type-label p-4 text-text-tertiary">Label</p>
            <p className="type-metadata p-4">Metadata · submitted 14 Mar, 09:12</p>
            <p className="type-numeric p-4">1 943 · 6.5 / 9 · ₹1,250.00</p>
            <p className="type-destructive p-4">Destructive text — irreversible action</p>
            <p className="p-4 text-sm text-text-placeholder">Placeholder text</p>
            <p className="p-4 text-sm text-text-disabled">Disabled text</p>
          </div>
        </Section>

        <Section
          title="Complete control states"
          note="Every shared control in every state, so nothing is judged from its resting appearance alone. Tab through this section to review the single focus treatment on each surface."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3 rounded-[14px] border border-separator bg-surface-1 p-5">
              <p className="type-label text-text-tertiary">Buttons</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button>Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="link">Link</Button>
                <Button variant="destructive">Delete</Button>
                <Button disabled>Disabled</Button>
                <Button variant="outline" disabled>
                  Disabled
                </Button>
                <Button size="sm" variant="secondary">
                  Small
                </Button>
                <Button size="icon" variant="outline" aria-label="Search">
                  <Search aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="space-y-3 rounded-[14px] border border-separator bg-surface-1 p-5">
              <p className="type-label text-text-tertiary">Fields</p>
              <Input placeholder="Placeholder" />
              <Input defaultValue="Filled value" />
              <Input aria-invalid="true" defaultValue="Invalid value" />
              <p className="type-destructive text-xs">Enter a rating between 100 and 3000.</p>
              <Input disabled defaultValue="Disabled" />
              <Textarea placeholder="Notes visible to organisers only" />
            </div>
            <div className="space-y-3 rounded-[14px] border border-separator bg-surface-1 p-5">
              <p className="type-label text-text-tertiary">Selection</p>
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox defaultChecked /> Checked
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox /> Unchecked
                </label>
                <label className="flex items-center gap-2 text-sm text-text-disabled">
                  <Checkbox disabled /> Disabled
                </label>
              </div>
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 text-sm">
                  <Switch defaultChecked /> On
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Switch /> Off
                </label>
                <label className="flex items-center gap-2 text-sm text-text-disabled">
                  <Switch disabled /> Disabled
                </label>
              </div>
            </div>
            <div className="space-y-3 rounded-[14px] border border-separator bg-surface-1 p-5">
              <p className="type-label text-text-tertiary">Separators and grouping</p>
              <p className="type-secondary-body">
                Grouped rows share one hairline instead of each becoming a bordered card.
              </p>
              <Separator />
              <div className="inset-list divide-hairline">
                <div className="flex items-center justify-between p-3 text-sm">
                  <span>Publish pairings automatically</span>
                  <Switch defaultChecked />
                </div>
                <div className="flex items-center justify-between p-3 text-sm">
                  <span>Notify players by email</span>
                  <Switch />
                </div>
                <div className="flex items-center justify-between p-3 text-sm text-text-disabled">
                  <span>Send WhatsApp reminders</span>
                  <Switch disabled />
                </div>
              </div>
            </div>
          </div>
        </Section>
      </div>
    </div>
  );
}
