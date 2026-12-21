// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RegistrationFormBundle } from "@/services/registration/registrationForms.functions";
import type { RegistrationFormRow } from "@/services/registration/registration.types";
import type { WorkspaceForm } from "@/services/registration/registrationWorkspace.functions";

const mocks = vi.hoisted(() => ({
  current: null as unknown,
  getForm: vi.fn(),
  saveForm: vi.fn(),
  publishForm: vi.fn(),
  closeForm: vi.fn(),
  reopenForm: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/errors/toast", () => ({ toastError: mocks.toastError }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/lib/registration/unsaved-draft", () => ({
  clearUnsavedDraft: vi.fn(),
  readUnsavedDraft: vi.fn(() => null),
  writeUnsavedDraft: vi.fn(),
}));
vi.mock("@/services/registration/registrationForms.functions", () => ({
  bundleToBuilderFields: (fields: unknown[]) => fields,
  closeRegistrationForm: mocks.closeForm,
  getRegistrationForm: mocks.getForm,
  publishRegistrationForm: mocks.publishForm,
  reopenRegistrationForm: mocks.reopenForm,
  saveRegistrationForm: mocks.saveForm,
  applyTemplate: vi.fn(),
  getRegistrationTemplate: vi.fn(),
}));

const { useRegistrationFormEditor } =
  await import("@/components/registration/center/useRegistrationFormEditor");

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";
const FORM_ID = "22222222-2222-4222-8222-222222222222";

function bundle(name: string, status: RegistrationFormRow["status"] = "draft") {
  const form: RegistrationFormRow = {
    id: FORM_ID,
    organization_id: "org-1",
    tournament_id: TOURNAMENT_ID,
    event_id: null,
    name,
    description: null,
    status,
    version: 1,
    opens_at: null,
    closes_at: null,
    capacity: null,
    waitlist_enabled: true,
    approval_mode: "manual",
    duplicate_policy: "warn",
    confirmation_message: null,
    coupon_enabled: false,
    coupon_code: null,
    coupon_discount: null,
    payment_entry_fee: 0,
    tournament_selection: {},
    public_token: "public-token",
    created_by: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
  return { form, fields: [], coupon_entry_fee: 0 } satisfies RegistrationFormBundle;
}

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const summary: WorkspaceForm = {
    id: FORM_ID,
    name: "Original",
    status: "draft",
    display_status: "draft",
    public_token: "public-token",
    target_type: "tournament",
    target_id: TOURNAMENT_ID,
    target_name: "Tournament",
    target_slug: "tournament",
    tournament_count: 1,
    registrations: 0,
    pending: 0,
    created_at: "2026-01-01T00:00:00.000Z",
  };
  client.setQueryData(["registration-workspace", "forms"], [summary]);
  const hook = renderHook(
    () => useRegistrationFormEditor({ tournamentId: TOURNAMENT_ID }, "Tournament"),
    { wrapper: wrapper(client) },
  );
  return { client, ...hook };
}

beforeEach(() => {
  mocks.current = bundle("Original");
  mocks.getForm.mockImplementation(() => Promise.resolve(mocks.current));
  mocks.saveForm.mockImplementation(({ data }: { data: { settings: { name: string } } }) => {
    const saved = bundle(data.settings.name);
    mocks.current = saved;
    return Promise.resolve(saved);
  });
  mocks.publishForm.mockImplementation(({ data }: { data: { settings: { name: string } } }) => {
    const saved = bundle(data.settings.name, "published");
    mocks.current = saved;
    return Promise.resolve(saved);
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("registration workspace save synchronization", () => {
  it("uses the saved response immediately and keeps consecutive edits current", async () => {
    const { result, client } = setup();
    await waitFor(() => expect(result.current.settings.name).toBe("Original"));

    act(() => result.current.patchSettings({ name: "First saved name" }));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.dirty).toBe(false));
    expect(result.current.settings.name).toBe("First saved name");
    expect(
      client.getQueryData<RegistrationFormBundle>(["registration-form", TOURNAMENT_ID])?.form?.name,
    ).toBe("First saved name");
    expect(
      client.getQueryData<WorkspaceForm[]>(["registration-workspace", "forms"])?.[0]?.name,
    ).toBe("First saved name");

    act(() => result.current.patchSettings({ name: "Second saved name" }));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.dirty).toBe(false));
    expect(result.current.settings.name).toBe("Second saved name");
    expect(
      client.getQueryData<RegistrationFormBundle>(["registration-form", TOURNAMENT_ID])?.form?.name,
    ).toBe("Second saved name");

    const refreshed = renderHook(
      () => useRegistrationFormEditor({ tournamentId: TOURNAMENT_ID }, "Tournament"),
      {
        wrapper: wrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })),
      },
    );
    await waitFor(() => expect(refreshed.result.current.settings.name).toBe("Second saved name"));
    refreshed.unmount();
  });

  it("does not let an older read or save response replace newer draft edits", async () => {
    const { result, client } = setup();
    await waitFor(() => expect(result.current.settings.name).toBe("Original"));

    let resolveStaleRead: ((value: RegistrationFormBundle) => void) | undefined;
    mocks.getForm.mockImplementationOnce(
      () => new Promise((resolve) => (resolveStaleRead = resolve)),
    );
    const staleRead = client.refetchQueries({
      queryKey: ["registration-form", TOURNAMENT_ID],
      exact: true,
    });
    await waitFor(() => expect(resolveStaleRead).toBeDefined());

    let resolveSave: ((value: RegistrationFormBundle) => void) | undefined;
    mocks.saveForm.mockImplementationOnce(
      ({ data }: { data: { settings: { name: string } } }) =>
        new Promise((resolve) => {
          resolveSave = resolve;
          mocks.current = bundle(data.settings.name);
        }),
    );
    act(() => result.current.patchSettings({ name: "Submitted snapshot" }));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.saving).toBe(true));
    act(() => result.current.patchSettings({ name: "Newer unsaved edit" }));
    await act(async () => {
      resolveSave?.(bundle("Submitted snapshot"));
    });
    await waitFor(() => expect(result.current.saving).toBe(false));
    expect(result.current.settings.name).toBe("Newer unsaved edit");
    expect(result.current.dirty).toBe(true);

    resolveStaleRead?.(bundle("Original"));
    await staleRead;
    expect(
      client.getQueryData<RegistrationFormBundle>(["registration-form", TOURNAMENT_ID])?.form?.name,
    ).toBe("Submitted snapshot");
  });

  it("keeps the unsaved form input when the server rejects a save", async () => {
    const { result, client } = setup();
    await waitFor(() => expect(result.current.settings.name).toBe("Original"));
    mocks.saveForm.mockRejectedValueOnce(new Error("Save rejected"));

    act(() => result.current.patchSettings({ name: "Keep this unsaved" }));
    act(() => result.current.save());
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());

    expect(result.current.settings.name).toBe("Keep this unsaved");
    expect(result.current.dirty).toBe(true);
    expect(
      client.getQueryData<RegistrationFormBundle>(["registration-form", TOURNAMENT_ID])?.form?.name,
    ).toBe("Original");
  });
});
