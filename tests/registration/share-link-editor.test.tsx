// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ShareLinkEditor } from "@/components/registration/ShareLinkEditor";
import { isSlugConflict } from "@/lib/links/slug-conflict";

afterEach(cleanup);

function renderEditor(onSave = vi.fn().mockResolvedValue(undefined), onDone = vi.fn()) {
  render(
    <ShareLinkEditor
      prefix="/t/"
      suffix="/register"
      initialSlug="city-open"
      entity="tournament"
      onSave={onSave}
      onDone={onDone}
    />,
  );
  return { onSave, onDone, input: screen.getByLabelText("Link name") as HTMLInputElement };
}

describe("registration link name editor", () => {
  it("saves a new link name typed with spaces and capitals as a clean slug", async () => {
    const { onSave, onDone, input } = renderEditor();
    fireEvent.change(input, { target: { value: "City Open 2026" } });
    expect(input.value).toBe("city-open-2026");
    fireEvent.click(screen.getByRole("button", { name: "Save link" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("city-open-2026"));
    expect(onDone).toHaveBeenCalled();
  });

  it("rejects link names shorter than 3 characters without saving", () => {
    const { onSave, input } = renderEditor();
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Save link" }));
    expect(screen.getByRole("alert").textContent).toBe("Please use at least 3 characters.");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps the editor open and shows the server's reason when the name is taken", async () => {
    const onSave = vi
      .fn()
      .mockRejectedValue(new Error("That link name is already in use. Please choose another."));
    const { onDone, input } = renderEditor(onSave);
    fireEvent.change(input, { target: { value: "taken-name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save link" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "That link name is already in use. Please choose another.",
      ),
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it("recognises a duplicate link name from the database", () => {
    expect(
      isSlugConflict({ code: "23505", message: 'duplicate key value "tournaments_slug_key"' }),
    ).toBe(true);
    expect(isSlugConflict({ code: "23505", message: "events_org_name_unique" })).toBe(false);
  });
});

describe("share card link editing", () => {
  it("offers Edit link only when the organizer may rename the link", async () => {
    const { ShareCard } = await import("@/components/tournaments/ShareCard");
    const onEdit = vi.fn();
    const props = {
      title: "Public page",
      subtitle: "Your tournament is public.",
      url: "https://example.com/t/city-open",
      copied: false,
      onCopy: () => undefined,
      openHref: "/t/city-open",
      openLabel: "Open public page",
    };
    const { rerender } = render(<ShareCard {...props} />);
    expect(screen.queryByRole("button", { name: "Edit link" })).toBeNull();
    rerender(<ShareCard {...props} onEditUrl={onEdit} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit link" }));
    expect(onEdit).toHaveBeenCalledOnce();
  });
});
