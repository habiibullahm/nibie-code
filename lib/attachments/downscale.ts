"use client";

const MAX_SIDE = 2048;
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"];

// Target size, or null when the long side already fits.
export function scaledSize(width: number, height: number, maxSide = MAX_SIDE): { width: number; height: number } | null {
  const long = Math.max(width, height);
  if (!(long > maxSide)) return null;
  const ratio = maxSide / long;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

// PNG, JPEG or WebP, by declared type or file extension.
export function isReadableImage(file: File): boolean {
  return IMAGE_MIMES.includes(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
}

// Shrinks a large image before upload. The server never trusts this step. Any failure returns the original file.
// shortcut: OffscreenCanvas only, no <canvas> fallback; browsers without it upload the original (still capped by the size limit).
export async function downscaleImage(file: File): Promise<File> {
  if (!IMAGE_MIMES.includes(file.type)) return file;
  try {
    if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") return file;
    const bitmap = await createImageBitmap(file);
    try {
      const size = scaledSize(bitmap.width, bitmap.height);
      if (!size) return file;
      const canvas = new OffscreenCanvas(size.width, size.height);
      const context = canvas.getContext("2d");
      if (!context) return file;
      // JPEG has no alpha: paint white first so transparent PNGs don't turn black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, size.width, size.height);
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
      if (blob.type !== "image/jpeg") return file;
      return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}
