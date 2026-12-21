import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Legacy Arbiter home -> canonical Tournaments list.
 *
 * Deliberately NOT `/events`: canonical navigation for every role is built
 * around `/tournaments`.
 */
export const Route = createFileRoute("/orbiter/")({
  beforeLoad: () => {
    throw redirect({ to: "/workspace/tournaments", replace: true });
  },
});
