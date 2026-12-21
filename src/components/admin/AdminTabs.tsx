import { Link, useRouterState } from "@tanstack/react-router";
import { ClipboardList, Database, ScrollText, ShieldCheck } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  { value: "staff", to: "/admin/staff", label: "Staff & Arbiters", icon: ShieldCheck },
  { value: "audit", to: "/admin/audit", label: "Audit trail", icon: ScrollText },
  { value: "fide", to: "/admin/fide", label: "FIDE list", icon: Database },
];

export function AdminTabs({ showHomepageListings = false }: { showHomepageListings?: boolean }) {
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const tabs = showHomepageListings
    ? [
        ...TABS,
        {
          value: "homepage-listings",
          to: "/admin/homepage-listings",
          label: "Homepage listings",
          icon: ClipboardList,
        },
      ]
    : TABS;
  const value = tabs.find((tab) => pathname.startsWith(tab.to))?.value ?? "staff";

  return (
    <Tabs value={value}>
      <TabsList aria-label="Admin area">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} asChild>
            <Link to={tab.to}>
              <tab.icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
            </Link>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
