import { describe, expect, it, vi } from "vitest";
import { ensureContactPhotos } from "./contact-photos.js";

const NOW = new Date("2026-11-21T12:00:00.000Z");

function setup(options: { claimed?: boolean; photo?: string | null; fails?: boolean } = {}) {
  const updateMany = vi.fn().mockResolvedValue({ count: options.claimed === false ? 0 : 1 });
  const findFirst = vi.fn().mockResolvedValue({ linkedinUrl: "https://linkedin.com/in/ada" });
  const lookup = options.fails
    ? vi.fn().mockRejectedValue(new Error("down"))
    : vi
        .fn()
        .mockResolvedValue(
          options.photo === undefined ? "data:image/png;base64,AA==" : options.photo,
        );
  const notify = vi.fn();
  const deps = {
    prisma: { targetContact: { updateMany, findFirst } },
    profilePhotos: { lookup },
    accountEvents: { notify },
  };
  return { deps: deps as never, updateMany, lookup, notify };
}

const contact = (over: object = {}) => ({
  id: "c1",
  linkedinUrl: "https://linkedin.com/in/ada",
  photo: null,
  ...over,
});

describe("ensureContactPhotos", () => {
  it("looks up and saves the photo of a contact with a profile and no photo, then tells the screen", async () => {
    const { deps, updateMany, lookup, notify } = setup();
    await ensureContactPhotos(deps, "ws", [contact()], NOW);
    expect(lookup).toHaveBeenCalledWith("https://linkedin.com/in/ada");
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { id: "c1", spaceId: "ws" },
      data: { photo: "data:image/png;base64,AA==" },
    });
    expect(notify).toHaveBeenCalledWith("ws");
  });

  it("skips contacts that have a photo or no profile, without claiming anything", async () => {
    const { deps, updateMany, lookup } = setup();
    await ensureContactPhotos(
      deps,
      "ws",
      [contact({ photo: "data:image/png;base64,AA==" }), contact({ id: "c2", linkedinUrl: null })],
      NOW,
    );
    expect(updateMany).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("does not look up what another instance claimed", async () => {
    const { deps, lookup } = setup({ claimed: false });
    await ensureContactPhotos(deps, "ws", [contact()], NOW);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("keeps quiet when the profile has no picture or the service fails", async () => {
    const none = setup({ photo: null });
    await ensureContactPhotos(none.deps, "ws", [contact()], NOW);
    expect(none.notify).not.toHaveBeenCalled();
    const broken = setup({ fails: true });
    await expect(ensureContactPhotos(broken.deps, "ws", [contact()], NOW)).resolves.toBeUndefined();
    expect(broken.notify).not.toHaveBeenCalled();
  });

  it("does nothing when the deployment has no enrichment service", async () => {
    const { deps, updateMany } = setup();
    await ensureContactPhotos(
      { ...(deps as object), profilePhotos: undefined } as never,
      "ws",
      [contact()],
      NOW,
    );
    expect(updateMany).not.toHaveBeenCalled();
  });
});
