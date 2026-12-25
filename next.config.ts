import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // No script rules yet: they need a nonce on every page first.
  { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Inlined at build so the Worker needs no filesystem at request time (see lib/changelog-source.ts).
  env: { CHANGELOG_MARKDOWN: readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8") },
  outputFileTracingIncludes: {
    "/changelog": ["./CHANGELOG.md"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
