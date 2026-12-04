import { describe, expect, it } from "vitest";
import { createAddGuard, planAttachmentAdd } from "../../lib/attachments/draft-add";

const txt = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: "text/plain" });

describe("planAttachmentAdd", () => {
  it("stops at 3 files when earlier accepted files are included", () => {
    const first = planAttachmentAdd([], [txt("a.txt"), txt("b.txt")]);
    expect(first.accepted).toHaveLength(2);
    // A second add that sees the first one's files (the synchronous ref update) cannot exceed 3.
    const second = planAttachmentAdd(first.accepted, [txt("c.txt"), txt("d.txt")]);
    expect(second.accepted).toHaveLength(1);
    expect(second.refused).toMatch(/up to 3 files/);
  });

  it("would let a 4th file through if the earlier add were invisible (the stale-ref bug)", () => {
    const stale = planAttachmentAdd([], [txt("c.txt"), txt("d.txt"), txt("e.txt")]);
    expect(stale.accepted).toHaveLength(3);
  });

  it("refuses files that push the total over 20 MB", () => {
    const mb = 1024 * 1024;
    const first = planAttachmentAdd([], [txt("a.txt", 9 * mb), txt("b.txt", 9 * mb)]);
    const second = planAttachmentAdd(first.accepted, [txt("c.txt", 4 * mb)]);
    expect(second.accepted).toHaveLength(0);
    expect(second.refused).toMatch(/20 MB/);
  });

  it("ignores errored items and keeps a file-level error as an errored draft", () => {
    const plan = planAttachmentAdd([{ status: "error", sizeBytes: 5 }], [txt("a.txt"), new File(["x"], "a.exe")]);
    expect(plan.accepted.map((item) => item.status)).toEqual(["uploading", "error"]);
  });
});

describe("createAddGuard", () => {
  it("is valid until invalidated", () => {
    const guard = createAddGuard();
    const current = guard.begin();
    expect(current()).toBe(true);
    guard.invalidate();
    expect(current()).toBe(false);
    expect(guard.begin()()).toBe(true);
  });
});
