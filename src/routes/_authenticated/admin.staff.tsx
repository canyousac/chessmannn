import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  Check,
  Clock,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import "@/styles/staff-arbiters.css";
import { toast } from "sonner";
import {
  claimAcademyInvites,
  createOrbiterAccount,
  retryOrbiterAccessEmail,
  updateOrbiterDetails,
  linkOrbiterToExistingAccount,
  listOrbiterEmailStatuses,
  getMyAcademyMembership,
  listAcademyStaff,
  listAssignableEvents,
  listAssignableTournaments,
  listOrbiterAssignments,
  listPendingOrbiterInvites,
  saveOrbiterAccess,
  setOrbiterAccessStatus,
  deleteOrbiterPermanently,
  resetOrbiterPassword,
  setOrbiterMembership,
  type OrbiterAssignment,
} from "@/services/academy/academy.functions";
import {
  isUsablePasswordResetResult,
  isDeleteConfirmed,
  orbiterRowActions,
  ORBITER_ROW_ACTION_LABELS,
  type OrbiterRowAction,
} from "@/services/academy/orbiter-admin-actions";
import {
  ACADEMY_ROLE_LABELS,
  ORBITER_PERMISSION_LABELS,
  ORBITER_PERMISSIONS,
  isAcademyAdmin,
  type OrbiterPermission,
} from "@/services/academy/academy-authorization";
import {
  decideRestore,
  isManageableAsOrbiter,
  summarizeStaffRow,
  type AssignmentDraft,
} from "@/services/academy/orbiter-management";
import {
  describeOrbiterAccess,
  targetKey,
  tournamentCountLabel,
  FULL_ACCESS_LABEL,
  NO_ACCESS_LABEL,
} from "@/services/academy/orbiter-event-access";
import {
  OrbiterAccessDialog,
  isoToLocalInput,
  localInputToIso,
} from "@/components/academy/OrbiterAccessDialog";
import {
  OrbiterCredentialsPanel,
  type OrbiterCredentials,
} from "@/components/academy/OrbiterCredentialsPanel";
import { isUsableCredentialResult } from "@/services/academy/orbiter-credentials";
import type { OrbiterEmailDelivery } from "@/services/academy/orbiter-email";
import { OrbiterDetailsDialog } from "@/components/academy/OrbiterDetailsDialog";
import { saveOrbiterDetailsWithExistingAccount } from "@/services/academy/orbiter-details";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MemberStatus } from "@/services/academy/academy-authorization";

export const Route = createFileRoute("/_authenticated/admin/staff")({
  head: () => ({
    meta: [
      { title: "Staff & Arbiters — ChessManager" },
      {
        name: "description",
        content: "Academy admin: manage staff roles and temporary Arbiter tournament access.",
      },
      { property: "og:title", content: "Staff & Arbiters — ChessManager" },
      {
        property: "og:description",
        content: "Academy admin: manage staff roles and temporary Arbiter tournament access.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&display=swap",
      },
    ],
  }),
  // UI guard only — every server function below independently enforces
  // academy-admin authorization, so a manual URL entry cannot read data.
  beforeLoad: async () => {
    const membership = await getMyAcademyMembership();
    if (!membership || membership.status !== "active" || !isAcademyAdmin(membership.role)) {
      throw redirect({ to: "/workspace/tournaments" });
    }
  },
  component: StaffAndOrbitersPage,
});

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "active" || status === "staff"
      ? "ok"
      : status === "expired" || status === "pending"
        ? "warn"
        : "off";
  const label =
    status === "staff" ? "Full access" : status.charAt(0).toUpperCase() + status.slice(1);
  return <span className={`st ${tone}`}>{label}</span>;
}

function Avatar({ name }: { name: string }) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <span className={`av av-${hash % 6}`} aria-hidden="true">
      {initials}
    </span>
  );
}

function PermissionList({ permissions }: { permissions: OrbiterPermission[] }) {
  return (
    <div className="pcs">
      {ORBITER_PERMISSIONS.map((permission) => {
        const granted = permissions.includes(permission);
        return (
          <span key={permission} className={granted ? "pc" : "pc no"}>
            {granted ? <Check className="i" aria-hidden="true" /> : null}
            {ORBITER_PERMISSION_LABELS[permission]}
          </span>
        );
      })}
    </div>
  );
}

function formatExpiry(expiresAt: string | null): string {
  if (!expiresAt) return "No expiry";
  return new Date(expiresAt).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type ManageTarget =
  | { kind: "member"; userId: string; name: string | null; email: string | null }
  | { kind: "invite"; inviteId: string; name: string | null; email: string | null };

type MemberActionTarget = {
  userId: string;
  name: string;
  email: string | null;
  action: MemberAction;
};

type MemberAction = "reset_password" | "remove" | "restore" | "delete_permanently";

/** Compact ellipsis menu; owners/admins/members get no menu at all. */
function RowActions({
  actions,
  onManage,
  onAction,
}: {
  actions: OrbiterRowAction[];
  onManage: () => void;
  onAction: (action: MemberAction) => void;
}) {
  if (actions.length === 0)
    return (
      <span className="mt" style={{ textAlign: "right" }}>
        —
      </span>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="kb" aria-label="Arbiter actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {actions.map((action, index) => {
          const danger = action === "remove" || action === "delete_permanently";
          return (
            <div key={action}>
              {action === "delete_permanently" && index > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem
                className={danger ? "text-destructive focus:text-destructive" : undefined}
                onSelect={() => {
                  if (action === "manage_access") onManage();
                  else onAction(action);
                }}
              >
                {ORBITER_ROW_ACTION_LABELS[action]}
              </DropdownMenuItem>
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StaffAndOrbitersPage() {
  const queryClient = useQueryClient();
  const staffFn = useServerFn(listAcademyStaff);
  const assignmentsFn = useServerFn(listOrbiterAssignments);
  const tournamentsFn = useServerFn(listAssignableTournaments);
  const eventsFn = useServerFn(listAssignableEvents);
  const invitesFn = useServerFn(listPendingOrbiterInvites);
  const createAccountFn = useServerFn(createOrbiterAccount);
  const retryEmailFn = useServerFn(retryOrbiterAccessEmail);
  const detailsFn = useServerFn(updateOrbiterDetails);
  const linkFn = useServerFn(linkOrbiterToExistingAccount);
  const emailStatusesFn = useServerFn(listOrbiterEmailStatuses);
  const saveFn = useServerFn(saveOrbiterAccess);
  const statusFn = useServerFn(setOrbiterAccessStatus);
  const claimFn = useServerFn(claimAcademyInvites);
  const resetPasswordFn = useServerFn(resetOrbiterPassword);
  const membershipFn = useServerFn(setOrbiterMembership);
  const deleteOrbiterFn = useServerFn(deleteOrbiterPermanently);

  const [createOpen, setCreateOpen] = useState(false);
  const [manageTarget, setManageTarget] = useState<ManageTarget | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<Extract<
    ManageTarget,
    { kind: "member" }
  > | null>(null);
  const [restoring, setRestoring] = useState<OrbiterAssignment | null>(null);
  const [restoreExpiry, setRestoreExpiry] = useState("");
  const [credentials, setCredentials] = useState<OrbiterCredentials | null>(null);
  const [emailDelivery, setEmailDelivery] = useState<OrbiterEmailDelivery | null>(null);
  const [createdAssignments, setCreatedAssignments] = useState<AssignmentDraft[]>([]);
  const [resetCredentials, setResetCredentials] = useState<OrbiterCredentials | null>(null);
  const [actionTarget, setActionTarget] = useState<MemberActionTarget | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");

  const staff = useQuery({ queryKey: ["academy", "staff"], queryFn: () => staffFn() });
  const emailStatuses = useQuery({
    queryKey: ["academy", "email-statuses"],
    queryFn: () => emailStatusesFn(),
  });
  const assignments = useQuery({
    queryKey: ["academy", "orbiter-assignments"],
    queryFn: () => assignmentsFn(),
  });
  const tournaments = useQuery({
    queryKey: ["academy", "assignable-tournaments"],
    queryFn: () => tournamentsFn(),
  });
  // One academy-wide events read, shared by every row and both dialogs.
  const events = useQuery({
    queryKey: ["academy", "assignable-events"],
    queryFn: () => eventsFn(),
  });
  const invites = useQuery({
    queryKey: ["academy", "orbiter-invites"],
    queryFn: () => invitesFn(),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["academy"] });
  };

  const create = useMutation({
    mutationFn: (input: {
      email: string;
      displayName: string | null;
      assignments: AssignmentDraft[];
    }) => createAccountFn({ data: input }),
    onSuccess: (result, input) => {
      setCreateOpen(false);
      refresh();
      // The credentials panel renders from this immutable success result only.
      // A failed call can reach the client as an opaque object, which must
      // never open an empty "account created" panel.
      if (!isUsableCredentialResult(result)) {
        toast.error("The account was not created with usable credentials. Please try again.");
        return;
      }
      const { emailDelivery: delivery, ...handover } = result;
      setCredentials(handover);
      setEmailDelivery(delivery ?? null);
      setCreatedAssignments(input.assignments);
    },
    onError: (error: Error) => toastError(error, "Could not create the Arbiter account"),
  });

  const showDelivery = (delivery: OrbiterEmailDelivery) => {
    const isSetup = delivery.kind === "setup";
    if (delivery.status === "accepted")
      toast.success(
        isSetup
          ? "Sign-in email moved to the corrected address and a setup invitation was accepted by the provider; inbox delivery is not yet confirmed."
          : "Access email accepted by the provider; inbox delivery is not yet confirmed.",
      );
    else
      toast.warning(
        `${isSetup ? "Setup invitation not sent" : "Access email not sent"}: ${
          delivery.error ?? "unknown error"
        }. Use Resend access email to retry.`,
        { duration: 15000 },
      );
    if (delivery.setupStatus === "unknown")
      toast.info(
        "Setup status unknown: no password-setup invitation was sent. If the Arbiter has never signed in, use Reset password to hand over a new temporary password, or ask them to use Forgot password with their sign-in email.",
        { duration: 20000 },
      );
    refresh();
  };
  const editDetails = useMutation({
    mutationFn: (input: { userId: string; email: string; displayName: string | null }) =>
      saveOrbiterDetailsWithExistingAccount(
        input,
        (data) => detailsFn({ data }),
        (data) => linkFn({ data }),
      ),
    onSuccess: (result) => {
      setDetailsTarget(null);
      refresh();
      toast.success(result.message, { duration: 10000 });
      if (result.emailDelivery) showDelivery(result.emailDelivery);
    },
    onError: (error: Error) => toastError(error, "Could not save Arbiter details"),
  });
  const resendAccess = useMutation({
    mutationFn: (userId: string) => retryEmailFn({ data: { userId } }),
    onSuccess: showDelivery,
    onError: (error: Error) => toastError(error, "Could not resend the access email"),
  });

  // Re-sends the same email only; never re-creates the account or its grants.
  const retryEmail = useMutation({
    mutationFn: () => {
      if (!credentials) throw new Error("Nothing to retry");
      return retryEmailFn({
        data: {
          userId: credentials.userId,
          assignments: createdAssignments,
        },
      });
    },
    onSuccess: (delivery) => setEmailDelivery(delivery),
    onError: (error: Error) => toastError(error, "Could not retry the email"),
  });

  const save = useMutation({
    mutationFn: (input: {
      userId?: string | null;
      inviteId?: string | null;
      assignments: AssignmentDraft[];
    }) => saveFn({ data: input }),
    onSuccess: (result, input) => {
      setManageTarget(null);
      refresh();
      const delivery = result.emailDelivery;
      if (!delivery || !input.userId) {
        toast.success("Arbiter access updated.");
        return;
      }
      if (delivery.status === "accepted") {
        // Provider acceptance only; not proof of inbox delivery.
        toast.success("Arbiter access updated. Notification email accepted by the email provider.");
        return;
      }
      const userId = input.userId;
      const targets = input.assignments.filter((a) =>
        (result.newTargets ?? []).some((t) =>
          t.eventId ? t.eventId === a.eventId : t.tournamentId === a.tournamentId,
        ),
      );
      toast.warning(
        `Arbiter access updated, but the notification email was not sent${delivery.error ? `: ${delivery.error}` : "."}`,
        {
          duration: 15000,
          action: {
            label: "Retry email",
            onClick: () => {
              void retryEmailFn({ data: { userId, assignments: targets, kind: "added" } })
                .then((retry) =>
                  retry.status === "accepted"
                    ? toast.success("Notification email accepted by the email provider.")
                    : toast.error(retry.error ?? "The notification email was not sent."),
                )
                .catch((error: Error) => toastError(error, "Could not retry the email"));
            },
          },
        },
      );
    },
    onError: (error: Error) => toastError(error, "Could not update access"),
  });

  const lifecycle = useMutation({
    mutationFn: (input: {
      accessId: string;
      action: "revoke" | "restore";
      expiresAt?: string | null;
    }) => statusFn({ data: input }),
    onSuccess: (result) => {
      setRestoring(null);
      setRestoreExpiry("");
      refresh();
      toast.success(result.status === "revoked" ? "Access revoked." : "Access restored.");
    },
    onError: (error: Error) => toastError(error, "Could not change access status"),
  });

  const claim = useMutation({
    mutationFn: () => claimFn({ data: undefined }),
    onSuccess: () => refresh(),
  });

  const resetPassword = useMutation({
    mutationFn: (userId: string) => resetPasswordFn({ data: { userId } }),
    onSuccess: (result) => {
      setActionTarget(null);
      refresh();
      // The panel renders from this immutable success result only — a failed
      // call must never open an empty "temporary password" panel.
      if (!isUsablePasswordResetResult(result)) {
        toast.error("The password was not reset with usable credentials. Please try again.");
        return;
      }
      setResetCredentials({
        email: result.email,
        temporaryPassword: result.temporaryPassword,
        userId: result.userId,
        accountExisted: false,
      });
    },
    onError: (error: Error) => toastError(error, "Could not generate a temporary password"),
  });

  const membership = useMutation({
    mutationFn: (input: { userId: string; action: "remove" | "restore" }) =>
      membershipFn({ data: input }),
    onSuccess: (result) => {
      setActionTarget(null);
      refresh();
      toast.success(
        result.status === "active" ? "Arbiter access restored." : "Arbiter removed from academy.",
      );
    },
    onError: (error: Error) => toastError(error, "Could not update academy access"),
  });

  // Permanent deletion is a separate, irreversible action: soft Remove/Restore
  // above is unchanged and still the default way to take access away.
  const deleteOrbiter = useMutation({
    mutationFn: (userId: string) => deleteOrbiterFn({ data: { userId } }),
    onSuccess: () => {
      setActionTarget(null);
      setDeleteConfirmation("");
      refresh();
      toast.success("Arbiter deleted permanently.");
    },
    onError: (error: Error) => toastError(error, "Could not delete this Arbiter"),
  });

  const assignmentsByUser = useMemo(() => {
    const map = new Map<string, OrbiterAssignment[]>();
    for (const assignment of assignments.data ?? []) {
      const list = map.get(assignment.userId) ?? [];
      list.push(assignment);
      map.set(assignment.userId, list);
    }
    return map;
  }, [assignments.data]);

  const rows = useMemo(() => {
    const memberRows = (staff.data ?? []).map((member) => {
      const own = assignmentsByUser.get(member.userId) ?? [];
      const summary = summarizeStaffRow(member.role, own);
      return {
        key: `member-${member.userId}`,
        name: member.displayName ?? member.email ?? member.userId.slice(0, 8),
        email: member.email,
        role: member.role,
        memberStatus: (member.status ?? "active") as MemberStatus,
        pending: false,
        summary,
        assignments: own,
        target: isManageableAsOrbiter(member.role)
          ? ({
              kind: "member",
              userId: member.userId,
              name: member.displayName,
              email: member.email,
            } satisfies ManageTarget)
          : null,
      };
    });
    const inviteRows = (invites.data ?? []).map((invite) => ({
      key: `invite-${invite.inviteId}`,
      name: invite.displayName ?? invite.email,
      email: invite.email,
      role: "orbiter" as const,
      memberStatus: "active" as MemberStatus,
      pending: true,
      summary: summarizeStaffRow("orbiter", invite.assignments, { pending: true }),
      assignments: invite.assignments.map((assignment) => ({
        id: `${invite.inviteId}-${targetKey(assignment) ?? "invalid"}`,
        academyId: invite.academyId,
        tournamentId: assignment.tournamentId,
        tournamentName: assignment.tournamentName,
        eventId: assignment.eventId,
        eventName: assignment.eventName,
        targetKind: assignment.targetKind,
        userId: invite.inviteId,
        status: assignment.status,
        effectiveStatus: assignment.status,
        expiresAt: assignment.expiresAt,
        permissions: assignment.permissions,
        createdAt: invite.createdAt,
        updatedAt: invite.createdAt,
        pending: true,
      })),
      target: {
        kind: "invite",
        inviteId: invite.inviteId,
        name: invite.displayName,
        email: invite.email,
      } satisfies ManageTarget,
    }));
    return [...memberRows, ...inviteRows];
  }, [staff.data, invites.data, assignmentsByUser]);

  const manageInitial: AssignmentDraft[] = useMemo(() => {
    if (!manageTarget) return [];
    const row = rows.find((candidate) =>
      manageTarget.kind === "member"
        ? candidate.key === `member-${manageTarget.userId}`
        : candidate.key === `invite-${manageTarget.inviteId}`,
    );
    return (
      (row?.assignments ?? [])
        .filter((assignment) => assignment.status !== "revoked")
        // Targets are carried through unchanged, so editing never turns an
        // existing direct tournament assignment into an event assignment.
        .map((assignment) => ({
          tournamentId: assignment.tournamentId,
          eventId: assignment.eventId,
          permissions: assignment.permissions,
          expiresAt: assignment.expiresAt,
        }))
    );
  }, [manageTarget, rows]);

  /** Tournaments currently attached to each event, counted once per render. */
  const tournamentCountByEvent = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tournament of tournaments.data ?? []) {
      if (tournament.eventId) {
        counts.set(tournament.eventId, (counts.get(tournament.eventId) ?? 0) + 1);
      }
    }
    return counts;
  }, [tournaments.data]);

  const accessLinesFor = (row: (typeof rows)[number]) =>
    describeOrbiterAccess(
      row.assignments.map((assignment) => ({
        tournamentId: assignment.tournamentId,
        eventId: assignment.eventId,
        status: assignment.status,
        expiresAt: assignment.expiresAt,
        name: assignment.eventId ? assignment.eventName : assignment.tournamentName,
      })),
      { tournamentCountByEvent },
    );

  /** Access column / mobile field: same text on both. */
  const AccessSummary = ({ row }: { row: (typeof rows)[number] }) => {
    if (row.role !== "orbiter") return <>{FULL_ACCESS_LABEL}</>;
    const lines = accessLinesFor(row);
    if (lines.length === 0) return <>{NO_ACCESS_LABEL}</>;
    return (
      <div className="space-y-0.5">
        {lines.map((line) => (
          <p key={`${line.kind}-${line.label}`} className="truncate">
            {line.label}
            {line.detail ? <span className="text-text-muted"> / {line.detail}</span> : null}
          </p>
        ))}
      </div>
    );
  };

  const restoreDecision = restoring
    ? decideRestore(
        { status: restoring.status, expiresAt: restoring.expiresAt },
        localInputToIso(restoreExpiry),
      )
    : null;

  const orbiterRows = rows.filter((row) => row.role === "orbiter");

  const staffCount = rows.filter((row) => row.role !== "orbiter").length;
  const activeOrbiters = orbiterRows.filter(
    (row) => row.memberStatus === "active" && row.summary.status === "active",
  ).length;
  const weekAhead = Date.now() + 7 * 864e5;
  const expiringSoon = (assignments.data ?? []).filter(
    (a) =>
      a.effectiveStatus === "active" &&
      a.expiresAt !== null &&
      new Date(a.expiresAt).getTime() < weekAhead,
  ).length;

  const actionsFor = (row: (typeof rows)[number]) =>
    orbiterRowActions({ role: row.role, memberStatus: row.memberStatus, pending: row.pending });
  const onRowAction = (row: (typeof rows)[number]) => (action: MemberAction) =>
    setActionTarget({
      userId: row.key.replace("member-", ""),
      name: row.name,
      email: row.email,
      action,
    });

  return (
    <div className="staff-ref">
      <div className="crumbs">
        <span>Admin</span>/<b>Staff &amp; Arbiters</b>
      </div>
      <header className="hd">
        <div>
          <p className="lead">
            Arbiters are temporary operators with access only to what you explicitly grant, until it
            expires or is revoked.
          </p>
          <h1>Staff &amp; Arbiters</h1>
        </div>
        <div className="acts">
          <button
            type="button"
            className={`btn${claim.isPending ? " spin" : ""}`}
            onClick={() => claim.mutate()}
            disabled={claim.isPending}
            title="Activate invites for operators who have since signed up"
          >
            <RefreshCw className="i" aria-hidden="true" />
            Sync invites
          </button>
          <button type="button" className="btn b" onClick={() => setCreateOpen(true)}>
            <Plus className="i" aria-hidden="true" />
            Create Arbiter
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Admin area">
        <Link to="/admin/staff" aria-current="page">
          <ShieldCheck className="i" aria-hidden="true" />
          Staff &amp; Arbiters
        </Link>
        <Link to="/admin/audit">
          <ScrollText className="i" aria-hidden="true" />
          Audit trail
        </Link>
      </nav>

      <section className="sum" aria-label="Summary">
        <div className="seg">
          <span className="ic">
            <ShieldCheck className="i" aria-hidden="true" />
          </span>
          <div>
            <div className="k">Academy staff</div>
            <div className="v">{staffCount}</div>
          </div>
        </div>
        <div className="seg">
          <span className="ic">
            <KeyRound className="i" aria-hidden="true" />
          </span>
          <div>
            <div className="k">Active Arbiters</div>
            <div className="v">
              {activeOrbiters}
              <small>of {orbiterRows.length}</small>
            </div>
          </div>
        </div>
        <div className="seg">
          <span className="ic">
            <Clock className="i" aria-hidden="true" />
          </span>
          <div>
            <div className="k">Expiring in 7 days</div>
            <div className="v">{expiringSoon}</div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="chd">
          <span className="ico">
            <ShieldCheck className="i" aria-hidden="true" />
          </span>
          <div>
            <h2 className="ct">Academy staff</h2>
            <p className="sub">
              Admins and owners cannot be managed as Arbiters. Their access comes from their academy
              role.
            </p>
          </div>
        </div>
        {staff.isPending ? (
          <p className="msg">Loading staff…</p>
        ) : staff.isError ? (
          <p className="msg err">Could not load academy staff.</p>
        ) : (
          <div className="tw">
            <div className="hr" aria-hidden="true">
              <span>Name</span>
              <span>Email</span>
              <span>Role</span>
              <span>Status</span>
              <span>Access</span>
              <span>Expires</span>
              <span />
            </div>
            {rows.map((row) => (
              <div key={row.key} className="sr">
                <div className="who">
                  <Avatar name={row.name} />
                  <b>{row.name}</b>
                </div>
                <span className="em">{row.email ?? "—"}</span>
                <span>{ACADEMY_ROLE_LABELS[row.role]}</span>
                <StatusBadge
                  status={row.memberStatus !== "active" ? "removed" : row.summary.status}
                />
                <span className="acc">
                  <AccessSummary row={row} />
                </span>
                <span className="mt">
                  {row.role === "orbiter" ? formatExpiry(row.summary.nextExpiry) : "—"}
                </span>
                <RowActions
                  actions={actionsFor(row)}
                  onManage={() => row.target && setManageTarget(row.target)}
                  onAction={onRowAction(row)}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="chd">
          <span className="ico">
            <KeyRound className="i" aria-hidden="true" />
          </span>
          <div>
            <h2 className="ct">Arbiter access</h2>
            <p className="sub">
              Assignments control which events and tournaments an Arbiter can access. Access stops
              when it expires or is revoked.
            </p>
          </div>
        </div>
        {assignments.isPending ? (
          <p className="msg">Loading assignments…</p>
        ) : assignments.isError ? (
          <p className="msg err">Could not load orbiter assignments.</p>
        ) : orbiterRows.length === 0 ? (
          <div className="empty">
            <div className="ghost" aria-hidden="true">
              <div>
                <i />
                <span />
              </div>
              <div>
                <i />
                <span />
              </div>
            </div>
            <h3>No Arbiters yet</h3>
            <p>Create an operator account with temporary access to specific tournaments.</p>
            <button type="button" className="btn b sm" onClick={() => setCreateOpen(true)}>
              <Plus className="i" aria-hidden="true" />
              Create Arbiter
            </button>
          </div>
        ) : (
          orbiterRows.map((row) => (
            <div key={`detail-${row.key}`} className="ob">
              <div className="oh">
                <div className="who">
                  <Avatar name={row.name} />
                  <div className="min-w-0">
                    <b>{row.name}</b>
                    <small>{row.email ?? "—"}</small>
                  </div>
                </div>
                <StatusBadge status={row.summary.status} />
                {row.target ? (
                  <button
                    type="button"
                    className="btn g sm"
                    onClick={() => setManageTarget(row.target)}
                  >
                    <Pencil className="i" aria-hidden="true" />
                    Edit access
                  </button>
                ) : null}
              </div>
              {row.target?.kind === "member" ? (
                <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (row.target?.kind === "member") setDetailsTarget(row.target);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                    Edit details
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      resendAccess.isPending ||
                      row.memberStatus !== "active" ||
                      row.summary.status !== "active"
                    }
                    onClick={() => {
                      if (row.target?.kind === "member") resendAccess.mutate(row.target.userId);
                    }}
                  >
                    <RefreshCw className="h-4 w-4" />
                    {resendAccess.isPending && resendAccess.variables === row.target.userId
                      ? "Sending…"
                      : "Resend access email"}
                  </Button>
                  {(() => {
                    const latest = emailStatuses.data?.find(
                      (attempt) =>
                        attempt.user_id ===
                        (row.target?.kind === "member" ? row.target.userId : ""),
                    );
                    return latest ? (
                      <span className="type-caption-1 text-muted-foreground" role="status">
                        Email:{" "}
                        {latest.status === "accepted"
                          ? "accepted by provider"
                          : latest.status === "sending"
                            ? "sending / awaiting confirmation"
                            : "not sent"}
                      </span>
                    ) : null;
                  })()}
                </div>
              ) : null}
              {row.assignments.length === 0 ? (
                <p className="msg">No event or tournament assignments.</p>
              ) : (
                [
                  { kind: "event" as const, heading: "Events" },
                  { kind: "tournament" as const, heading: "Standalone tournaments" },
                ].flatMap(({ kind, heading }) => {
                  const group = row.assignments.filter(
                    (assignment) => (assignment.eventId ? "event" : "tournament") === kind,
                  );
                  if (group.length === 0) return [];
                  return [
                    <p key={`${row.key}-${kind}-heading`} className="gh">
                      {heading}
                    </p>,
                    ...group.map((assignment) => {
                      const pending = "pending" in assignment && assignment.pending === true;
                      const label =
                        (assignment.eventId ? assignment.eventName : assignment.tournamentName) ??
                        (assignment.eventId ?? assignment.tournamentId ?? "").slice(0, 8);
                      const detail = assignment.eventId
                        ? tournamentCountLabel(tournamentCountByEvent.get(assignment.eventId) ?? 0)
                        : null;
                      return (
                        <div key={assignment.id} className="gr">
                          <div className="gt">
                            <b>
                              {label}
                              {detail ? <span> / {detail}</span> : null}
                            </b>
                            <div className="r">
                              {pending || assignment.effectiveStatus !== "active" ? (
                                <StatusBadge
                                  status={pending ? "pending" : assignment.effectiveStatus}
                                />
                              ) : null}
                              <span>{formatExpiry(assignment.expiresAt)}</span>
                              {!pending && assignment.status === "active" ? (
                                <button
                                  type="button"
                                  className="rv"
                                  onClick={() =>
                                    lifecycle.mutate({
                                      accessId: assignment.id,
                                      action: "revoke",
                                    })
                                  }
                                >
                                  Revoke access
                                </button>
                              ) : null}
                              {!pending && assignment.status !== "active" ? (
                                <button
                                  type="button"
                                  className="rv ok"
                                  onClick={() => {
                                    setRestoring(assignment as OrbiterAssignment);
                                    setRestoreExpiry(isoToLocalInput(assignment.expiresAt));
                                  }}
                                >
                                  Restore access
                                </button>
                              ) : null}
                            </div>
                          </div>
                          <PermissionList permissions={assignment.permissions} />
                        </div>
                      );
                    }),
                  ];
                })
              )}
            </div>
          ))
        )}
      </section>

      <OrbiterDetailsDialog
        subject={detailsTarget}
        saving={editDetails.isPending}
        onClose={() => setDetailsTarget(null)}
        onSubmit={(input) => editDetails.mutate(input)}
      />

      <OrbiterAccessDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        mode="create"
        tournaments={tournaments.data ?? []}
        events={events.data ?? []}
        saving={create.isPending}
        onSubmit={(input) => create.mutate(input)}
      />

      <OrbiterCredentialsPanel
        credentials={credentials}
        emailDelivery={emailDelivery}
        retrying={retryEmail.isPending}
        onRetryEmail={() => retryEmail.mutate()}
        onClose={() => {
          setCredentials(null);
          setEmailDelivery(null);
          setCreatedAssignments([]);
        }}
      />

      <OrbiterCredentialsPanel
        credentials={resetCredentials}
        variant="reset"
        onClose={() => setResetCredentials(null)}
      />

      <Dialog
        open={actionTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setActionTarget(null);
            setDeleteConfirmation("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {actionTarget?.action === "delete_permanently"
                ? "Delete Arbiter permanently?"
                : actionTarget?.action === "reset_password"
                  ? "Generate temporary password?"
                  : actionTarget?.action === "remove"
                    ? "Remove this Arbiter from the academy?"
                    : "Restore this Arbiter's access?"}
            </DialogTitle>
            <DialogDescription>
              {actionTarget?.action === "delete_permanently"
                ? "This permanently retires this academy’s Arbiter record and revokes its access. The global login account, other academy roles and historical records are preserved. This record cannot be restored."
                : actionTarget?.action === "reset_password"
                  ? "A new temporary password replaces the Arbiter's current password immediately. It is shown once, and they must change it at their next login. Tournament assignments, permissions and expiry are not affected."
                  : actionTarget?.action === "remove"
                    ? "They will immediately lose access to all assigned tournaments. Their access history and audit records will be preserved."
                    : "Academy access is reactivated. Tournament assignments stay revoked until you grant them again under Manage access."}
            </DialogDescription>
          </DialogHeader>
          <p className="type-subheadline text-muted-foreground">
            {actionTarget?.name}
            {actionTarget?.email ? ` · ${actionTarget.email}` : ""}
          </p>
          {actionTarget?.action === "delete_permanently" ? (
            <div className="space-y-1.5">
              <Label htmlFor="delete-confirmation">Type DELETE to confirm</Label>
              <Input
                id="delete-confirmation"
                autoComplete="off"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                placeholder="DELETE"
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setActionTarget(null);
                setDeleteConfirmation("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant={
                actionTarget?.action === "remove" || actionTarget?.action === "delete_permanently"
                  ? "destructive"
                  : "default"
              }
              disabled={
                resetPassword.isPending ||
                membership.isPending ||
                deleteOrbiter.isPending ||
                (actionTarget?.action === "delete_permanently" &&
                  !isDeleteConfirmed(deleteConfirmation))
              }
              onClick={() => {
                if (!actionTarget) return;
                if (actionTarget.action === "reset_password") {
                  resetPassword.mutate(actionTarget.userId);
                } else if (actionTarget.action === "delete_permanently") {
                  if (!isDeleteConfirmed(deleteConfirmation)) return;
                  deleteOrbiter.mutate(actionTarget.userId);
                } else {
                  membership.mutate({
                    userId: actionTarget.userId,
                    action: actionTarget.action === "remove" ? "remove" : "restore",
                  });
                }
              }}
            >
              {actionTarget?.action === "reset_password"
                ? "Generate"
                : actionTarget?.action === "remove"
                  ? "Remove Arbiter"
                  : actionTarget?.action === "delete_permanently"
                    ? "Delete permanently"
                    : "Restore access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <OrbiterAccessDialog
        open={manageTarget !== null}
        onOpenChange={(open) => {
          if (!open) setManageTarget(null);
        }}
        mode="edit"
        tournaments={tournaments.data ?? []}
        events={events.data ?? []}
        subject={manageTarget ? { name: manageTarget.name, email: manageTarget.email } : undefined}
        initialAssignments={manageInitial}
        saving={save.isPending}
        onSubmit={(input) =>
          save.mutate(
            manageTarget?.kind === "member"
              ? { userId: manageTarget.userId, assignments: input.assignments }
              : { inviteId: manageTarget?.inviteId ?? null, assignments: input.assignments },
          )
        }
      />

      <Dialog
        open={restoring !== null}
        onOpenChange={(open) => {
          if (!open) setRestoring(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Restore access</DialogTitle>
            <DialogDescription>
              Confirm when this access should end. Expired assignments cannot be restored without a
              new expiry.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="restore-expiry">Access expires</Label>
            <Input
              id="restore-expiry"
              type="datetime-local"
              value={restoreExpiry}
              onChange={(event) => setRestoreExpiry(event.target.value)}
            />
            {restoreDecision && !restoreDecision.allowed ? (
              <p className="type-subheadline text-destructive">{restoreDecision.reason}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRestoring(null)}>
              Cancel
            </Button>
            <Button
              disabled={!restoreDecision?.allowed || lifecycle.isPending}
              onClick={() => {
                if (!restoring) return;
                lifecycle.mutate({
                  accessId: restoring.id,
                  action: "restore",
                  expiresAt: localInputToIso(restoreExpiry),
                });
              }}
            >
              Restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
