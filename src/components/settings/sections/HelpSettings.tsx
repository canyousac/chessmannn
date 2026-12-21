import { useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, ExternalLink, RotateCcw, Search, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { resetFirstRun } from "@/lib/onboarding/first-run-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsSectionHeader } from "../primitives";
import { findArticle, searchHelp, type HelpArticle } from "../help/articles";
import { BugReportDialog } from "../help/BugReportDialog";
import { requestTourReplay } from "@/lib/onboarding/onboarding-store";

export type HelpPage = "help" | "terms" | "privacy";

export function HelpSettings({ page }: { page?: HelpPage } = {}) {
  const [section, setSection] = useState<string>(page ?? "menu");
  const [query, setQuery] = useState("");
  const [articleId, setArticleId] = useState<string | null>(null);
  const [bugOpen, setBugOpen] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [restarting, setRestarting] = useState(false);

  const restartOnboarding = async () => {
    setRestarting(true);
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) throw error ?? new Error("Not signed in");
      await resetFirstRun(data.user.id);
      // Full reload so the workspace shell re-reads onboarding state.
      window.location.assign("/dashboard");
    } catch {
      setRestarting(false);
      toast.error("Couldn't restart onboarding. Please try again.");
    }
  };
  const categories = useMemo(() => searchHelp(query), [query]);
  const article = articleId ? findArticle(articleId) : undefined;

  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Help & Support"
        description="Get help, review policies, or report an issue."
      />
      <AlertDialog open={restartOpen} onOpenChange={(next) => !restarting && setRestartOpen(next)}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-sm rounded-2xl sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Restart first-time onboarding?</AlertDialogTitle>
            <AlertDialogDescription>
              This will restart the onboarding flow the next time you continue. Your account,
              academy, tournaments, registrations, and other data will not be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restarting}>Cancel</AlertDialogCancel>
            <Button type="button" onClick={restartOnboarding} disabled={restarting}>
              {restarting ? "Restarting…" : "Restart Onboarding"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {section === "menu" ? (
        <ul className="divide-y divide-separator overflow-hidden rounded-xl border border-hairline bg-surface-0">
          {(
            [
              ["tour", "Take a Tour", "Restart the Getting Started tour from step one."],
              [
                "first_run",
                "Restart First-Time Onboarding",
                "Replay the first-time welcome and setup flow for testing.",
              ],
              ["help", "Help", "Browse guides and how-to articles."],
              ["terms", "Terms & Conditions", "Rules for using ChessManager."],
              ["privacy", "Privacy Policy", "How your data is handled."],
              ["bug", "Report a bug", "Tell us about a problem."],
            ] as const
          ).map(([id, label, desc]) => (
            <li key={id}>
              {id === "bug" || id === "tour" || id === "first_run" ? (
                <button
                  type="button"
                  onClick={() =>
                    id === "tour"
                      ? requestTourReplay()
                      : id === "first_run"
                        ? setRestartOpen(true)
                        : setBugOpen(true)
                  }
                  className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent"
                >
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block type-subheadline font-semibold text-foreground">
                      {label}
                    </span>
                    <span className="block type-footnote text-muted-foreground">{desc}</span>
                  </span>
                  {id === "first_run" && (
                    <RotateCcw
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  )}
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              ) : (
                <a
                  href={`/support?page=${id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent"
                >
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block type-subheadline font-semibold text-foreground">
                      {label}
                    </span>
                    <span className="block type-footnote text-muted-foreground">{desc}</span>
                  </span>
                  <ExternalLink
                    className="h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-6">
          {!page && !(section === "help" && article) && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSection("menu")}
              className="h-auto px-1 py-1 type-subheadline"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Help &amp; Support
            </Button>
          )}
          {section === "help" && (
            <div className="space-y-7">
              {article ? (
                <ArticleView article={article} onBack={() => setArticleId(null)} />
              ) : (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search help articles..."
                      aria-label="Search help articles"
                      className="pl-9 pr-9"
                    />
                    {query && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setQuery("")}
                        aria-label="Clear search"
                        className="absolute right-1 top-1/2 -translate-y-1/2"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  <div className="space-y-8" aria-live="polite">
                    {categories.length === 0 ? (
                      <p className="type-subheadline text-muted-foreground">
                        No articles match “{query.trim()}”. Try another word.
                      </p>
                    ) : (
                      categories.map((c) => (
                        <section key={c.id} className="space-y-3">
                          <h3 className="border-b border-separator pb-2 type-footnote font-semibold uppercase text-muted-foreground">
                            {c.title}
                          </h3>
                          <div className="divide-y divide-separator">
                            {c.articles.map((a) => (
                              <Button
                                key={a.id}
                                type="button"
                                variant="ghost"
                                onClick={() => setArticleId(a.id)}
                                className="h-auto min-h-16 w-full justify-start gap-3 whitespace-normal rounded-md px-2 py-3 text-left"
                              >
                                <span className="min-w-0 flex-1 space-y-1">
                                  <span className="block type-subheadline font-semibold leading-snug text-foreground">
                                    {a.title}
                                  </span>
                                  <span className="block type-footnote font-normal leading-snug text-muted-foreground">
                                    {a.description}
                                  </span>
                                </span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                              </Button>
                            ))}
                          </div>
                        </section>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          {section === "terms" && (
            <div>
              <SettingsSectionHeader title="Terms & Conditions" />
              <p className="mt-3 type-subheadline text-muted-foreground">
                Terms & Conditions coming soon.
              </p>
            </div>
          )}
          {section === "privacy" && (
            <div>
              <SettingsSectionHeader title="Privacy Policy" />
              <p className="mt-3 type-subheadline text-muted-foreground">
                Privacy Policy coming soon.
              </p>
            </div>
          )}
        </div>
      )}

      <BugReportDialog open={bugOpen} onOpenChange={setBugOpen} />
    </div>
  );
}

function ArticleView({ article, onBack }: { article: HelpArticle; onBack: () => void }) {
  return (
    <article className="space-y-6">
      <Button
        type="button"
        variant="ghost"
        onClick={onBack}
        className="h-auto px-1 py-1 type-subheadline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Help Center
      </Button>
      <SettingsSectionHeader title={article.title} description={article.description} />
      {article.sections.map((s) => (
        <section key={s.heading} className="space-y-2">
          <h3 className="type-headline font-semibold">{s.heading}</h3>
          {s.body && <p className="type-subheadline text-muted-foreground">{s.body}</p>}
          {s.steps && (
            <ol className="list-decimal space-y-1.5 pl-5 type-subheadline text-muted-foreground marker:text-foreground">
              {s.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </article>
  );
}
