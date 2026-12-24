import { isBlockedHostname } from "@/lib/web/ssrf";

const nibieRouter = "https://router.nibie.app/v1";

export function assertProviderBaseUrl(providerType: "nibie_router" | "openai_compatible", baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (providerType === "nibie_router") {
    if (trimmed !== nibieRouter) throw new Error("Nibie Router must use https://router.nibie.app/v1.");
    return trimmed;
  }
  let url: URL;
  try { url = new URL(trimmed); } catch { throw new Error("Base URL must be a valid URL."); }
  if (url.protocol !== "https:") throw new Error("Base URL must use HTTPS.");
  if (url.username || url.password) throw new Error("Base URL must not include credentials.");
  if (isBlockedHostname(url.hostname)) {
    throw new Error("Base URL host is not allowed.");
  }
  return trimmed;
}
