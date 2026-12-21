// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";

describe("avatar", () => {
  it("renders an image", () => {
    const { container } = render(
      <PlayerAvatar
        name="Siva Pullaiah Mangali"
        playerId="738d15ad-5884-46ae-afa8-4bd9c4107d04"
        avatarSlug={null}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toContain("/avatars/");
  });
});
