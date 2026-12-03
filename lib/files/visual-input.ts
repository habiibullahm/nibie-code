// Shared checks for files that may need a vision read (chat attachments and Room files).
// Pure functions: no I/O, no secrets.

export type VisualImageMime = "image/png" | "image/jpeg" | "image/webp";

export const SCAN_TOO_LONG_ERROR = "That scan is longer than 10 pages. Split it and upload the parts.";
export const SCANNED_PDF_MAX_PAGES = 10;
// A PDF whose text layer averages fewer characters per page than this is treated as a scan.
export const SCANNED_PDF_MIN_CHARS_PER_PAGE = 20;

/** The image type the leading bytes prove, or null. The file name and declared type are never trusted. */
export function imageMimeFromBytes(bytes: Uint8Array): VisualImageMime | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const ascii = (start: number, text: string) => bytes.length >= start + text.length && [...text].every((char, index) => bytes[start + index] === char.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  return null;
}

/** Scanned reading runs only when the env flag is exactly "true". */
export function scannedPdfReadingEnabled() {
  return process.env.VISION_READ_SCANNED_PDFS === "true";
}

/**
 * "text": use the text layer (also whenever the flag is off, so today's behaviour stays).
 * "scanned": the text layer is thin and the scan can be read. "scan-too-long": scanned but over 10 pages, never partly read.
 */
export function classifyPdfText(input: { pageCount: number; textChars: number; flagEnabled: boolean }): "text" | "scanned" | "scan-too-long" {
  if (!input.flagEnabled) return "text";
  if (input.textChars / Math.max(1, input.pageCount) >= SCANNED_PDF_MIN_CHARS_PER_PAGE) return "text";
  return input.pageCount > SCANNED_PDF_MAX_PAGES ? "scan-too-long" : "scanned";
}
