// Tells shared workspace pages whether they render for a signed-in organizer
// or inside the public, read-only /demo. Presentation only: the demo's
// read-only guarantee lives in DemoQueryProvider and the server guard.
import { createContext, useContext, type ReactNode } from "react";

export interface WorkspaceModeValue {
  demo: boolean;
  /** Where "Tournaments" / "Back to tournaments" leads in this mode. */
  tournamentsPath: "/workspace/tournaments" | "/demo";
  /** Called when a demo visitor reaches a section that needs an account. */
  onRestricted: (section: string) => void;
}

const DEFAULT_MODE: WorkspaceModeValue = {
  demo: false,
  tournamentsPath: "/workspace/tournaments",
  onRestricted: () => undefined,
};

const WorkspaceModeContext = createContext<WorkspaceModeValue>(DEFAULT_MODE);

export function WorkspaceModeProvider({
  value,
  children,
}: {
  value: WorkspaceModeValue;
  children: ReactNode;
}) {
  return <WorkspaceModeContext.Provider value={value}>{children}</WorkspaceModeContext.Provider>;
}

export function useWorkspaceMode(): WorkspaceModeValue {
  return useContext(WorkspaceModeContext);
}
