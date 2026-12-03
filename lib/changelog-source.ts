import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseChangelog, getWhatsNewPreview } from "@/lib/changelog";

export function loadChangelog() {
  // next.config.ts inlines the file; the fs read is the fallback outside a Next build.
  return parseChangelog(process.env.CHANGELOG_MARKDOWN ?? readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8"));
}

export function loadWhatsNewPreview() {
  try {
    return getWhatsNewPreview(loadChangelog());
  } catch {
    return null;
  }
}
