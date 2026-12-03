import { afterEach, describe, expect, it, vi } from "vitest";
import { downscaleImage, isReadableImage, scaledSize } from "../../lib/attachments/downscale";

describe("scaledSize", () => {
  it("scales the long side to 2048 and rounds", () => {
    expect(scaledSize(4000, 3000)).toEqual({ width: 2048, height: 1536 });
    expect(scaledSize(1000, 3000)).toEqual({ width: 683, height: 2048 });
  });
  it("returns null when no scaling is needed", () => {
    expect(scaledSize(2048, 1000)).toBeNull();
    expect(scaledSize(800, 600)).toBeNull();
  });
});

describe("isReadableImage", () => {
  it("matches png, jpeg and webp by type or extension only", () => {
    expect(isReadableImage(new File(["x"], "a.png", { type: "image/png" }))).toBe(true);
    expect(isReadableImage(new File(["x"], "a.JPEG"))).toBe(true);
    expect(isReadableImage(new File(["x"], "a.webp", { type: "image/webp" }))).toBe(true);
    expect(isReadableImage(new File(["x"], "a.gif", { type: "image/gif" }))).toBe(false);
    expect(isReadableImage(new File(["x"], "a.pdf", { type: "application/pdf" }))).toBe(false);
  });
});

describe("downscaleImage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the same file when createImageBitmap is missing", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const file = new File(["x"], "big.png", { type: "image/png" });
    expect(await downscaleImage(file)).toBe(file);
  });

  it("returns the same file when decoding fails", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("bad")));
    vi.stubGlobal("OffscreenCanvas", class {});
    const file = new File(["x"], "big.png", { type: "image/png" });
    expect(await downscaleImage(file)).toBe(file);
  });

  it("never touches PDFs or other types", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
    expect(await downscaleImage(pdf)).toBe(pdf);
    expect(decode).not.toHaveBeenCalled();
  });

  it("returns the same file when it is small enough", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 800, height: 600, close: vi.fn() }));
    vi.stubGlobal("OffscreenCanvas", class {});
    const file = new File(["x"], "small.png", { type: "image/png" });
    expect(await downscaleImage(file)).toBe(file);
  });

  it("re-encodes a large image as a .jpg at 2048 px", async () => {
    const convertToBlob = vi.fn().mockResolvedValue(new Blob(["jpg"], { type: "image/jpeg" }));
    const canvases: Array<{ width: number; height: number }> = [];
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 4000, height: 3000, close: vi.fn() }));
    vi.stubGlobal("OffscreenCanvas", class {
      constructor(public width: number, public height: number) { canvases.push(this); }
      getContext() { return { fillRect: vi.fn(), drawImage: vi.fn() }; }
      convertToBlob = convertToBlob;
    });
    const out = await downscaleImage(new File(["x"], "holiday.photo.png", { type: "image/png" }));
    expect(out.name).toBe("holiday.photo.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(canvases[0]).toMatchObject({ width: 2048, height: 1536 });
    expect(convertToBlob).toHaveBeenCalledWith({ type: "image/jpeg", quality: 0.85 });
  });
});
