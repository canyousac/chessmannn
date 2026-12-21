import { createFileRoute } from "@tanstack/react-router";
import { HelpSettings, type HelpPage } from "@/components/settings/sections/HelpSettings";

const PAGES: HelpPage[] = ["help", "terms", "privacy"];

export const Route = createFileRoute("/support")({
  validateSearch: (search: Record<string, unknown>): { page: HelpPage } => ({
    page: PAGES.includes(search["page"] as HelpPage) ? (search["page"] as HelpPage) : "help",
  }),
  head: () => ({
    meta: [
      { title: "Help & Support — ChessManager" },
      { name: "description", content: "Help articles, terms and privacy policy for ChessManager." },
      { property: "og:title", content: "Help & Support — ChessManager" },
      {
        property: "og:description",
        content: "Help articles, terms and privacy policy for ChessManager.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SupportPage,
});

function SupportPage() {
  const { page } = Route.useSearch();
  return (
    <main className="mx-auto min-h-dvh max-w-3xl bg-background px-4 py-10 sm:px-6">
      <HelpSettings key={page} page={page} />
    </main>
  );
}
