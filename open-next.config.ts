import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// The app has no ISR or tag revalidation, so a read-only cache over the static assets is enough for prerendered
// pages. No KV, R2, D1 or Durable Object bindings are needed. Switch to KV or R2 only if ISR is introduced.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
