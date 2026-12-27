import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cronRequest, cronRoutes } from "../../cloudflare/cron";

describe("cloudflare cron mapping", () => {
  it("routes the purge schedule with the bearer secret", () => {
    const purge = cronRequest("15 3 * * *", " s3cret ");
    expect(new URL(purge.url).pathname).toBe("/api/cron/purge-temporary-chats");
    expect(purge.headers.get("authorization")).toBe("Bearer s3cret");
  });

  it("routes the usage reconciliation schedule", () => {
    expect(new URL(cronRequest("*/15 * * * *", "s3cret").url).pathname).toBe("/api/cron/reconcile-usage");
  });

  it("fails closed on an unknown schedule or a missing secret", () => {
    expect(() => cronRequest("1 1 * * *", "s3cret")).toThrow(/No route mapped/);
    expect(() => cronRequest("15 3 * * *", undefined)).toThrow(/CRON_SECRET/);
    expect(() => cronRequest("15 3 * * *", "  ")).toThrow(/CRON_SECRET/);
  });

  it("keeps wrangler.jsonc triggers in sync with the route map", () => {
    const text = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
    const config = JSON.parse(text) as { triggers: { crons: string[] } };
    expect([...config.triggers.crons].sort()).toEqual(Object.keys(cronRoutes).sort());
  });
});
