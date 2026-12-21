import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export function RecoveryLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col bg-background px-5 py-8 text-foreground sm:px-10 sm:py-12">
      <header>
        <ChessManagerLogo className="h-8 w-auto" />
      </header>
      <section className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center py-10">
        <h1 className="font-display text-2xl font-semibold sm:text-3xl">{title}</h1>
        <div className="mt-6">{children}</div>
        <Button variant="link" className="mt-6 self-start px-0" asChild>
          <Link to="/auth">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to sign in
          </Link>
        </Button>
      </section>
      <footer className="text-xs text-muted-foreground">
        chessmanager.in · Chess tournament management
      </footer>
    </main>
  );
}
