import { beforeEach, describe, expect, it, vi } from "vitest";

const order: string[] = [];
const spend = {
  reserve: vi.fn(),
  finalize: vi.fn(),
  release: vi.fn(),
};
vi.mock("@/lib/usage/spend", () => ({
  reserveGenerationSpend: (...args: unknown[]) => spend.reserve(...args),
  finalizeGenerationSpend: (...args: unknown[]) => spend.finalize(...args),
  releaseGenerationSpend: (...args: unknown[]) => spend.release(...args),
}));

import { meteredVisualRead } from "@/lib/files/metered-read";
import type { VisualReadResult } from "@/lib/files/visual-reader";

type Row = { id?: string; user_id: string; source_key: string; status: string; created_at: string };

const file = { kind: "image" as const, mimeType: "image/png", filename: "a.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) };
const accepted = { accepted: true, credits_charged: 3, credits_used: 3, credits_remaining: 497, reset_at: "2026-12-07T00:00:00.000Z" };
const okRead: VisualReadResult = { ok: true, text: "hello", truncated: false, usage: { inputTokens: 1200, outputTokens: 80, reasoningTokens: 0, totalTokens: 1280, source: "provider" }, providerCalled: true };

function fakeClient(opts: { rows?: Row[]; reserve?: unknown; start?: unknown } = {}) {
  const rows: Row[] = opts.rows ?? [];
  const rpcs: Record<string, unknown> = {
    reserve_weekly_ai_usage: { data: accepted, error: null },
    start_weekly_ai_usage: { data: true, error: null },
    release_weekly_ai_usage: { data: true, error: null },
  };
  if (opts.reserve) rpcs.reserve_weekly_ai_usage = opts.reserve;
  if (opts.start) rpcs.start_weekly_ai_usage = opts.start;
  const client = {
    rows,
    rpc: vi.fn((name: string) => {
      order.push(name);
      const result = rpcs[name];
      return { single: async () => result, then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) };
    }),
    from: () => ({
      insert: async (row: Omit<Row, "created_at">) => {
        order.push("insert run");
        if (rows.some((r) => r.user_id === row.user_id && r.source_key === row.source_key && r.status === "reading")) {
          return { error: { code: "23505" } };
        }
        rows.push({ ...row, created_at: new Date().toISOString() });
        return { error: null };
      },
      update: (patch: { status: string }) => {
        const filters: Array<[string, string, unknown]> = [];
        const builder = {
          eq: (col: string, value: unknown) => (filters.push(["eq", col, value]), builder),
          lt: (col: string, value: unknown) => (filters.push(["lt", col, value]), builder),
          then: (resolve: (value: unknown) => unknown) => {
            if (!filters.some(([op]) => op === "lt")) order.push(`update run ${patch.status}`);
            for (const row of rows) {
              const hit = filters.every(([op, col, value]) => {
                const cell = (row as Record<string, unknown>)[col] as string;
                return op === "eq" ? cell === value : cell < (value as string);
              });
              if (hit) row.status = patch.status;
            }
            return Promise.resolve({ error: null }).then(resolve);
          },
        };
        return builder;
      },
    }),
  };
  return client;
}

function run(client: ReturnType<typeof fakeClient>, reader: (...args: never[]) => Promise<VisualReadResult>, sourceKey = "upload:1") {
  return meteredVisualRead({
    supabase: client as never,
    userId: "user-1",
    requestId: "req-1",
    sourceKey,
    file,
    signal: new AbortController().signal,
    reader: (async (...args: never[]) => {
      order.push("reader");
      return reader(...args);
    }) as never,
  });
}

describe("meteredVisualRead", () => {
  beforeEach(() => {
    order.length = 0;
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    spend.reserve.mockReset().mockResolvedValue({ ok: true, reservedMicros: 150_000 });
    spend.finalize.mockReset().mockImplementation(async () => (order.push("spend finalize"), true));
    spend.release.mockReset().mockImplementation(async () => void order.push("spend release"));
  });

  it("charges once on success, in order, with nothing released", async () => {
    const client = fakeClient();
    const result = await run(client, async () => okRead);
    expect(result).toEqual({ ok: true, text: "hello", truncated: false });
    expect(order).toEqual(["insert run", "reserve_weekly_ai_usage", "reader", "start_weekly_ai_usage", "spend finalize", "update run complete"]);
    expect(spend.release).not.toHaveBeenCalled();
    expect(client.rows[0].status).toBe("complete");
  });

  it("refunds credits but finalizes spend when the provider was called and failed", async () => {
    const client = fakeClient();
    const result = await run(client, async () => ({ ok: false, error: "Nibie couldn't read that file. Please try again.", kind: "provider", usage: null, providerCalled: true }));
    expect(result).toEqual({ ok: false, error: "Nibie couldn't read that file. Please try again.", status: 502 });
    expect(order).toEqual(["insert run", "reserve_weekly_ai_usage", "reader", "release_weekly_ai_usage", "spend finalize", "update run failed"]);
    expect(spend.release).not.toHaveBeenCalled();
    // null usage on a provider call is estimated, never dropped.
    expect(spend.finalize).toHaveBeenCalledWith(expect.objectContaining({ generationId: expect.any(String), actualMicros: expect.any(Number) }));
    expect(spend.finalize.mock.calls[0][0].actualMicros).toBeGreaterThan(0);
  });

  it("releases credits and spend when the provider was never called", async () => {
    const client = fakeClient();
    const result = await run(client, async () => ({ ok: false, error: "Reading images isn't available right now.", kind: "not_configured", usage: null, providerCalled: false }));
    expect(result).toEqual({ ok: false, error: "Reading images isn't available right now.", status: 503 });
    expect(order).toEqual(["insert run", "reserve_weekly_ai_usage", "reader", "release_weekly_ai_usage", "spend release", "update run failed"]);
    expect(spend.finalize).not.toHaveBeenCalled();
  });

  it.each([["timeout", 504], ["not_configured", 503], ["provider", 502], ["blank", 422]] as const)("maps a %s failure to %i, whatever its copy", async (kind, status) => {
    const result = await run(fakeClient(), async () => ({ ok: false, error: "any copy", kind, usage: null, providerCalled: true }));
    expect(result).toMatchObject({ ok: false, error: "any copy", status });
  });

  it("never starts usage when the reader fails", async () => {
    await run(fakeClient(), async () => ({ ok: false, error: "x", kind: "provider", usage: null, providerCalled: true }));
    expect(order).not.toContain("start_weekly_ai_usage");
  });

  it("returns the gate's 429 without calling the reader and marks the run failed", async () => {
    const client = fakeClient({ reserve: { data: { ...accepted, accepted: false, credits_charged: 0, credits_remaining: 0 }, error: null } });
    const reader = vi.fn();
    const result = await run(client, reader as never);
    expect(result).toEqual({ ok: false, error: "You've reached your weekly Nibie usage limit.", status: 429 });
    expect(reader).not.toHaveBeenCalled();
    expect(client.rows[0].status).toBe("failed");
  });

  it("returns 409 on a concurrent read without calling the reader", async () => {
    const reader = vi.fn();
    const result = await run(fakeClient({ rows: [{ id: "x", user_id: "user-1", source_key: "upload:1", status: "reading", created_at: new Date().toISOString() }] }), reader as never);
    expect(result).toEqual({ ok: false, error: "That file is already being read.", status: 409 });
    expect(reader).not.toHaveBeenCalled();
    expect(order).not.toContain("reserve_weekly_ai_usage");
  });

  it("marks a stale reading row failed and proceeds with the new read", async () => {
    const stale: Row = { id: "old", user_id: "user-1", source_key: "upload:1", status: "reading", created_at: new Date(Date.now() - 5 * 60_000).toISOString() };
    const client = fakeClient({ rows: [stale] });
    const result = await run(client, async () => okRead);
    expect(result).toMatchObject({ ok: true });
    expect(stale.status).toBe("failed");
    expect(client.rows).toHaveLength(2);
  });

  it("does not touch another source's stale row", async () => {
    const other: Row = { id: "old", user_id: "user-1", source_key: "upload:2", status: "reading", created_at: new Date(Date.now() - 5 * 60_000).toISOString() };
    await run(fakeClient({ rows: [other] }), async () => okRead);
    expect(other.status).toBe("reading");
  });

  it("still releases credits when the reader throws", async () => {
    const result = await run(fakeClient(), async () => { throw new Error("boom"); });
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(order).toContain("release_weekly_ai_usage");
    expect(order).not.toContain("start_weekly_ai_usage");
    expect(spend.finalize).toHaveBeenCalledTimes(1);
  });

  it("treats a failed start as a failure: credits released, spend finalized", async () => {
    const client = fakeClient({ start: { data: false, error: null } });
    const result = await run(client, async () => okRead);
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(order).toContain("release_weekly_ai_usage");
    expect(client.rows[0].status).toBe("failed");
  });
});
