// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emptyBranding } from "@/lib/events/registration-branding";

const mocks = vi.hoisted(() => ({
  getBranding: vi.fn(),
  saveBranding: vi.fn(),
  updateEvent: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return { ...actual, useServerFn: (fn: unknown) => fn };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/errors/toast", () => ({ toastError: mocks.toastError }));
vi.mock("@/hooks/useOrganization", () => ({
  useOrganization: () => ({ organization: { id: "org-1", logoUrl: null } }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ upload: vi.fn(), getPublicUrl: vi.fn() }) } },
}));
vi.mock("@/services/registration/formBranding.functions", () => ({
  getFormBranding: mocks.getBranding,
  saveFormBranding: mocks.saveBranding,
}));
vi.mock("@/services/events/events.functions", () => ({ updateEvent: mocks.updateEvent }));

import { RegistrationBrandingEditor } from "@/components/registration/branding/RegistrationBrandingEditor";

const FORM_ID = "22222222-2222-4222-8222-222222222222";

function renderEditor() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = render(
    <RegistrationBrandingEditor
      formId={FORM_ID}
      organizationId="org-1"
      eventId={null}
      tournamentId={null}
    />,
    { wrapper },
  );
  return { queryClient, ...view };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeEach(() => {
  mocks.getBranding.mockResolvedValue(emptyBranding);
  mocks.saveBranding.mockImplementation(({ data }: { data: { branding: typeof emptyBranding } }) =>
    Promise.resolve({
      ...data.branding,
      host: { ...data.branding.host, name: "Server saved host" },
    }),
  );
});

describe("Display Details save synchronization", () => {
  it("renders and caches the successful server response", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderEditor();
    const hostName = await screen.findByLabelText("Host name");

    await user.type(hostName, "Draft organizer name");
    await user.click(screen.getByRole("button", { name: "Save all changes" }));

    await waitFor(() => expect(hostName).toHaveValue("Server saved host"));
    expect(queryClient.getQueryData(["registration-branding", FORM_ID])).toMatchObject({
      host: { name: "Server saved host" },
    });
  });

  it("preserves the unsaved input and dirty state after a rejected save", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderEditor();
    const hostName = await screen.findByLabelText("Host name");
    mocks.saveBranding.mockRejectedValueOnce(new Error("Save rejected"));

    await user.type(hostName, "Keep this input");
    await user.click(screen.getByRole("button", { name: "Save all changes" }));

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(hostName).toHaveValue("Keep this input");
    expect(screen.getByRole("button", { name: "Save all changes" })).toBeTruthy();
    expect(queryClient.getQueryData(["registration-branding", FORM_ID])).toEqual(emptyBranding);
  });
});
