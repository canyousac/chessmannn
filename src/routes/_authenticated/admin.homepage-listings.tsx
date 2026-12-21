import { createFileRoute, redirect } from "@tanstack/react-router";
import { HomepageListingsAdminPage } from "@/components/admin/HomepageListingsAdminPage";
import { supabase } from "@/integrations/supabase/client";
import { loadIsGlobalAdmin } from "@/services/academy/home-academy-role";

export const Route = createFileRoute("/_authenticated/admin/homepage-listings")({
  head: () => ({
    meta: [
      { title: "Homepage Listings — ChessManager" },
      {
        name: "description",
        content: "Review, schedule and publish eligible academy tournament listings.",
      },
      { property: "og:title", content: "Homepage Listings — ChessManager" },
      {
        property: "og:description",
        content: "Review, schedule and publish eligible academy tournament listings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user || !(await loadIsGlobalAdmin(data.user.id))) {
      throw redirect({ to: "/workspace/tournaments" });
    }
  },
  component: HomepageListingsAdminPage,
});
