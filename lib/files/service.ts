import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildRoomFilePath, fileDeletionOutcome, inspectRoomFile, type InspectedRoomFile, type StorageDeleteResult } from "@/lib/files/inspect";
import { MAX_ROOM_FILES, ROOM_FILES_BUCKET } from "@/lib/files/limits";
import type { RoomFileSummary } from "@/lib/files/types";
import { embedFileTexts, embeddingKeyConfigured, UPLOAD_EMBEDDING_TIMEOUT_MS } from "@/lib/files/embeddings";
import { chunkRoomFileText } from "@/lib/files/chunks";
import { meteredVisualRead } from "@/lib/files/metered-read";

type QueryError = { message?: string; code?: string } | null;
type RpcResult = { data: unknown; error: QueryError };

type RowQuery = {
  select: (columns: string, options?: { count?: "exact"; head?: boolean }) => RowQuery;
  eq: (column: string, value: string) => RowQuery;
  in: (column: string, values: string[]) => RowQuery;
  order: (column: string, options: { ascending: boolean }) => RowQuery;
  limit: (count: number) => RowQuery;
  insert: (row: Record<string, unknown> | Record<string, unknown>[]) => RowQuery;
  delete: () => RowQuery;
  maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: QueryError }>;
  then: (resolve: (value: { data: unknown; error: QueryError; count?: number | null }) => unknown) => Promise<unknown>;
};

export type RoomFileClient = {
  from: (table: string) => RowQuery;
  storage: {
    from: (bucket: string) => {
      upload: (path: string, body: Uint8Array, options: { contentType: string; upsert: boolean }) => Promise<{ error: QueryError }>;
      remove: (paths: string[]) => Promise<{ error: QueryError }>;
    };
  };
  /** Optional; when present, upload fills embeddings after lexical indexing. */
  rpc?: (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;
};

// What a Room file upload needs to read an image or scanned PDF: the cookie-bound client that is charged, and the request's identity.
export type RoomFileReadOptions = { supabase: SupabaseClient; requestId: string; signal: AbortSignal; reader?: Parameters<typeof meteredVisualRead>[0]["reader"] };

const unavailable = "That room is no longer available.";
const saveFailed = "We couldn't save that file. Please try again.";
const listFailed = "Files couldn't be loaded. Please try again.";
const missingFile = "That file is no longer available.";

function storageResult(error: QueryError): StorageDeleteResult {
  if (!error) return "removed";
  const message = `${error.message ?? ""} ${error.code ?? ""}`.toLowerCase();
  if (message.includes("not found") || message.includes("does not exist") || error.code === "404") return "missing";
  return "failed";
}

export async function listRoomFiles(client: RoomFileClient, roomId: string): Promise<{ data?: RoomFileSummary[]; error?: string }> {
  const { data: room, error: roomError } = await client.from("rooms").select("id").eq("id", roomId).maybeSingle();
  if (roomError) return { error: listFailed };
  if (!room) return { error: unavailable };
  const listed = await client.from("room_files").select("id,original_name,mime_type,size_bytes,created_at,read_by").eq("room_id", roomId).order("created_at", { ascending: true });
  const { data, error } = await Promise.resolve(listed).then((value) => value as { data: RoomFileSummary[] | null; error: QueryError });
  if (error || !data) return { error: listFailed };
  return {
    data: data.map((row) => ({
      id: row.id,
      original_name: row.original_name,
      mime_type: row.mime_type,
      size_bytes: row.size_bytes,
      created_at: row.created_at,
      read_by: row.read_by === "vision" ? "vision" : "text",
    })),
  };
}

export async function saveRoomFile(client: RoomFileClient, ownerId: string, roomId: string, file: { filename: string; mimeType: string; bytes: Uint8Array }, reading?: RoomFileReadOptions): Promise<{ data?: RoomFileSummary; error?: string; status?: number }> {
  const checked = await inspectRoomFile(file);
  if ("error" in checked) return { error: checked.error };
  const { data: room, error: roomError } = await client.from("rooms").select("id").eq("id", roomId).maybeSingle();
  if (roomError) return { error: saveFailed };
  if (!room) return { error: unavailable };
  const counted = await client.from("room_files").select("id", { count: "exact", head: true }).eq("room_id", roomId);
  const countResult = await Promise.resolve(counted).then((value) => value as { count?: number | null; error: QueryError; data: unknown });
  if (countResult.error) return { error: saveFailed };
  if ((countResult.count ?? 0) >= MAX_ROOM_FILES) return { error: "This room already has 20 files." };

  const fileId = randomUUID();
  const stored = buildRoomFilePath(ownerId, roomId, fileId, "needsReading" in checked ? checked.needsReading.extension : checked.extension);
  if ("error" in stored) return { error: saveFailed };

  let inspected: InspectedRoomFile & { readBy: "text" | "vision" };
  if ("needsReading" in checked) {
    if (!reading) return { error: "Reading images isn't available right now.", status: 503 };
    // Every cheap check above ran first, so a paid read is only started for a file that can be saved.
    const sourceKey = `room:${roomId}:${createHash("sha256").update(file.bytes).digest("hex")}`;
    const read = await meteredVisualRead({
      supabase: reading.supabase,
      userId: ownerId,
      requestId: reading.requestId,
      sourceKey,
      file: { kind: checked.needsReading.kind, mimeType: checked.needsReading.mimeType, filename: checked.needsReading.displayName, bytes: file.bytes },
      signal: reading.signal,
      reader: reading.reader,
    });
    if (!read.ok) return { error: read.error, status: read.status };
    const { displayName, extension, mimeType, sizeBytes } = checked.needsReading;
    // shortcut: a storage or insert failure after a good read is retried with a second read and charge, add reuse of the complete run if it shows up.
    inspected = { displayName, extension, mimeType, sizeBytes, text: read.text, truncated: read.truncated, readBy: "vision" };
  } else {
    inspected = { ...checked, readBy: "text" };
  }
  const uploaded = await client.storage.from(ROOM_FILES_BUCKET).upload(stored.path, file.bytes, { contentType: inspected.mimeType, upsert: false });
  if (uploaded.error) return { error: saveFailed };

  const inserted = await client.from("room_files").insert({
    id: fileId,
    user_id: ownerId,
    room_id: roomId,
    original_name: inspected.displayName,
    mime_type: inspected.mimeType,
    size_bytes: inspected.sizeBytes,
    storage_path: stored.path,
    extracted_text: inspected.text,
    extracted_truncated: inspected.truncated,
    read_by: inspected.readBy,
  }).select("id,original_name,mime_type,size_bytes,created_at,read_by").maybeSingle();
  if (inserted.error || !inserted.data) {
    await client.storage.from(ROOM_FILES_BUCKET).remove([stored.path]);
    return { error: saveFailed };
  }
  // Lexical index first so save never depends on the embedding provider.
  const chunks = chunkRoomFileText(inspected.text).map((chunk) => ({
    id: randomUUID(),
    file_id: fileId,
    user_id: ownerId,
    room_id: roomId,
    chunk_index: chunk.index,
    content: chunk.text,
  }));
  const indexed = await client.from("room_file_chunks").insert(chunks);
  const indexResult = await Promise.resolve(indexed).then((value) => value as { error: QueryError });
  if (indexResult.error) {
    await client.from("room_files").delete().eq("id", fileId).eq("room_id", roomId);
    await client.storage.from(ROOM_FILES_BUCKET).remove([stored.path]);
    return { error: saveFailed };
  }
  // Best-effort vector fill after lexical rows exist; timeout or failure leaves maintenance to backfill.
  if (embeddingKeyConfigured() && client.rpc && chunks.length) {
    try {
      const vectors = await embedFileTexts(chunks.map((chunk) => chunk.content), { timeoutMs: UPLOAD_EMBEDDING_TIMEOUT_MS });
      await Promise.resolve(client.rpc("fill_room_file_embeddings", {
        p_room_id: roomId,
        p_rows: chunks.map((chunk, i) => ({ id: chunk.id, embedding: vectors[i] })),
      }));
    } catch { /* Lexical search remains available. */ }
  }
  const row = inserted.data as RoomFileSummary;
  return {
    data: {
      id: String(row.id),
      original_name: String(row.original_name),
      mime_type: String(row.mime_type),
      size_bytes: Number(row.size_bytes),
      created_at: String(row.created_at),
      read_by: row.read_by === "vision" ? "vision" : "text",
    },
  };
}

export async function deleteRoomFile(client: RoomFileClient, ownerId: string, roomId: string, fileId: string) {
  const { data, error } = await client.from("room_files").select("id,storage_path").eq("id", fileId).eq("room_id", roomId).maybeSingle();
  if (error) return { error: saveFailed };
  if (!data) return { error: missingFile };
  const storagePath = String(data.storage_path ?? "");
  if (!storagePath.startsWith(`${ownerId}/${roomId}/`)) return { error: missingFile };
  const removed = await client.storage.from(ROOM_FILES_BUCKET).remove([storagePath]);
  const storage = storageResult(removed.error);
  if (storage === "failed") return fileDeletionOutcome(storage, false);
  const deleted = await client.from("room_files").delete().eq("id", fileId).eq("room_id", roomId).select("id").maybeSingle();
  return fileDeletionOutcome(storage, !deleted.error && Boolean(deleted.data));
}

export async function deleteRoomFileObjects(client: RoomFileClient, ownerId: string, roomId: string) {
  const listed = await client.from("room_files").select("storage_path").eq("room_id", roomId);
  const { data, error } = await Promise.resolve(listed).then((value) => value as { data: { storage_path: string }[] | null; error: QueryError });
  if (error || !data) return { error: "The room is still here because its files could not be listed." };
  const paths = data.map((row) => row.storage_path).filter((path) => path.startsWith(`${ownerId}/`));
  if (!paths.length) return {};
  const removed = await client.storage.from(ROOM_FILES_BUCKET).remove(paths);
  if (removed.error) return { error: "The room is still here because its files could not be removed from storage." };
  return {};
}
