import "server-only";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { operationalCodes } from "@/lib/observability/codes";
import { logError } from "@/lib/observability/logger";
import { readVisualFile, VISION_READ_PROMPT, type VisualReadResult } from "@/lib/files/visual-reader";
import {
  finalizeGenerationSpend,
  releaseGenerationSpend,
  releaseWeeklyUsageHold,
  reserveUsageBeforeGeneration,
  startWeeklyUsage,
} from "@/lib/usage/guards";
import { estimateUsageFromText, withCostEstimate } from "@/lib/usage/provider-usage";

const mode = "Balanced" as const;
const STALE_READ_MS = 120_000;
const genericError = "Nibie couldn't read that file. Please try again.";
const timeoutError = "Reading that file took too long. Please try again.";
const notConfiguredError = "Reading images isn't available right now.";
// shortcut: bytes cap keeps the no-usage estimate near a real image/page token count, tune if providers bill otherwise.
const ESTIMATE_BYTES_CAP = 64_000;

export type MeteredReadResult =
  | { ok: true; text: string; truncated: boolean }
  | { ok: false; error: string; status: number };

function statusFor(error: string) {
  if (error === timeoutError) return 504;
  if (error === notConfiguredError) return 503;
  return 422;
}

/** One Balanced chat reservation per read: charged only when the read succeeds, otherwise refunded. */
export async function meteredVisualRead(input: {
  supabase: SupabaseClient;
  userId: string;
  requestId: string;
  sourceKey: string;
  file: { kind: "image" | "pdf"; mimeType: string; filename: string; bytes: Uint8Array };
  signal: AbortSignal;
  reader?: typeof readVisualFile;
}): Promise<MeteredReadResult> {
  const { supabase, userId, requestId, sourceKey, file, signal, reader = readVisualFile } = input;
  const runs = () => supabase.from("file_read_runs");

  // A crashed process can leave a `reading` row that would block this source forever.
  try {
    await runs()
      .update({ status: "failed", completed_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("source_key", sourceKey)
      .eq("status", "reading")
      .lt("created_at", new Date(Date.now() - STALE_READ_MS).toISOString());
  } catch {
    // best effort: a live row still yields the 409 below
  }

  const runId = randomUUID();
  const { error: insertError } = await runs().insert({ id: runId, user_id: userId, source_key: sourceKey, status: "reading" });
  if (insertError) {
    if (insertError.code === "23505") return { ok: false, error: "That file is already being read.", status: 409 };
    logError("file_read.run_create_failed", { requestId, code: operationalCodes.requestFailed });
    return { ok: false, error: genericError, status: 503 };
  }

  const finishRun = async (status: "complete" | "failed") => {
    try {
      await runs()
        .update({ status, completed_at: new Date().toISOString() })
        .eq("id", runId)
        .eq("user_id", userId)
        .eq("status", "reading");
    } catch {
      logError("file_read.run_update_failed", { requestId, code: operationalCodes.requestFailed });
    }
  };

  const gate = await reserveUsageBeforeGeneration({ supabase, userId, generationId: runId, mode, usageKind: "chat", requestId });
  if (!gate.ok) {
    await finishRun("failed");
    await gate.release();
    return { ok: false, error: gate.error, status: gate.status };
  }

  let result: VisualReadResult = { ok: false, error: genericError, usage: null, providerCalled: true };
  let started = false;
  try {
    result = await reader({ ...file, signal });
    if (result.ok) {
      started = await startWeeklyUsage({ supabase, generationId: runId, requestId, logicalMode: mode });
      if (!started) result = { ok: false, error: genericError, usage: result.usage, providerCalled: true };
    }
  } catch {
    // A throw may have happened after the provider was reached: keep providerCalled true so spend is finalized, not released.
  } finally {
    // Release is refused once started, so only unstarted reads are refunded.
    if (!started) await releaseWeeklyUsageHold({ supabase, generationId: runId, requestId, logicalMode: mode });
  }

  if (result.ok || result.providerCalled) {
    const usage = result.usage ?? estimateUsageFromText({
      promptChars: VISION_READ_PROMPT.length + Math.min(file.bytes.length, ESTIMATE_BYTES_CAP),
      outputChars: result.ok ? result.text.length : 0,
    });
    await finalizeGenerationSpend({
      supabase,
      userId,
      generationId: runId,
      actualMicros: withCostEstimate(mode, usage).estimatedUsdMicros,
      requestId,
    });
  } else {
    await releaseGenerationSpend({ supabase, userId, generationId: runId, requestId });
  }

  if (result.ok) {
    await finishRun("complete");
    return { ok: true, text: result.text, truncated: result.truncated };
  }
  await finishRun("failed");
  return { ok: false, error: result.error, status: statusFor(result.error) };
}
