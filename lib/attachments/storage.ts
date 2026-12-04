import "server-only";

import { randomUUID } from "node:crypto";
import {
  ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS,
  ATTACHMENT_TYPES,
  ATTACHMENT_UPLOAD_SESSION_TTL_MS,
  CHAT_ATTACHMENT_STAGING_BUCKET,
  CHAT_ATTACHMENTS_BUCKET,
  MAX_ATTACHMENT_BYTES,
  MAX_DRAFT_ATTACHMENTS,
  type AttachmentExtension,
} from "@/lib/attachments/limits";
import { attachmentErrors, attachmentName, checkAttachmentFile } from "@/lib/attachments/rules";
import {
  attachmentsUnavailable,
  checkDraftCapacity,
  purgeExpiredDraftAttachments,
  saveDraftAttachment,
  tooManyDrafts,
  type AttachmentClient,
} from "@/lib/attachments/service";
import { extractAttachment } from "@/lib/attachments/extract";
import type { AttachmentSummary } from "@/lib/attachments/types";
import type { MeteredReadResult } from "@/lib/files/metered-read";
import { getSupabasePublicConfig } from "@/lib/config/supabase";
import { schemaUnavailable } from "@/lib/chat/schema-error";
import { operationalCodes } from "@/lib/observability/codes";
import { logError } from "@/lib/observability/logger";

type QueryError = { message?: string; code?: string } | null;
type Result<T> = { data: T; error: QueryError; count?: number | null };

type SessionQuery = PromiseLike<Result<unknown>> & {
  select: (columns: string, options?: { count?: "exact"; head?: boolean }) => SessionQuery;
  eq: (column: string, value: string) => SessionQuery;
  lt: (column: string, value: string) => SessionQuery;
  insert: (row: Record<string, unknown>) => SessionQuery;
  delete: () => SessionQuery;
  maybeSingle: () => PromiseLike<Result<Record<string, unknown> | null>>;
};

type AttachmentRowQuery = PromiseLike<Result<unknown>> & {
  select: (columns: string, options?: { count?: "exact"; head?: boolean }) => AttachmentRowQuery;
  eq: (column: string, value: string) => AttachmentRowQuery;
  maybeSingle: () => PromiseLike<Result<Record<string, unknown> | null>>;
};

type StorageBucket = {
  createSignedUploadUrl: (path: string) => Promise<{ data: { signedUrl: string; token: string; path: string } | null; error: QueryError }>;
  createSignedUrl: (
    path: string,
    expiresIn: number,
    options?: { download?: string | boolean },
  ) => Promise<{ data: { signedUrl: string } | null; error: QueryError }>;
  download: (path: string) => Promise<{ data: Blob | null; error: QueryError }>;
  upload: (path: string, body: Uint8Array, options: { contentType: string; upsert: boolean }) => Promise<{ error: QueryError }>;
  remove: (paths: string[]) => Promise<{ data: unknown; error: QueryError }>;
};

export type AttachmentUploadClient = Omit<AttachmentClient, "storage"> & {
  storage: { from: (bucket: string) => StorageBucket };
};

export type UploadInitTicket = {
  uploadId: string;
  path: string;
  token: string;
  bucket: string;
  tusEndpoint: string;
  contentType: string;
};

type SessionRow = {
  id: string;
  user_id: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  declared_size: number;
  expires_at: string;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sessions(client: AttachmentUploadClient) {
  return client.from("attachment_upload_sessions") as unknown as SessionQuery;
}

function buildStagingPath(ownerId: string, uploadId: string, extension: AttachmentExtension) {
  // Server-generated path only: first folder is auth.uid() for Storage RLS.
  return `${ownerId}/drafts/${uploadId}/${uploadId}.${extension}`;
}

function tusSignedEndpoint() {
  const { url } = getSupabasePublicConfig();
  return `${url.replace(/\/$/, "")}/storage/v1/upload/resumable/sign`;
}

async function removeStaging(client: AttachmentUploadClient, path: string) {
  await client.storage.from(CHAT_ATTACHMENT_STAGING_BUCKET).remove([path]).then(() => undefined, () => undefined);
}

/** Drop expired staging sessions + objects for this owner (TTL reconcile for abandoned uploads). */
export async function reconcileAbandonedAttachmentUploads(client: AttachmentUploadClient, ownerId: string, now = Date.now()) {
  const expired = await sessions(client)
    .select("id,storage_path")
    .eq("user_id", ownerId)
    .lt("expires_at", new Date(now).toISOString());
  const rows = (await Promise.resolve(expired).then((value) => value as Result<Array<{ id: string; storage_path: string }> | null>)).data ?? [];
  for (const row of rows) {
    await removeStaging(client, row.storage_path);
    await Promise.resolve(sessions(client).delete().eq("id", row.id)).then(() => undefined, () => undefined);
  }
  await purgeExpiredDraftAttachments(client, ownerId, now);
}

/** Owner-only short-lived signed URL for a sent attachment's original bytes. */
export async function createAttachmentDownloadUrl(
  client: AttachmentUploadClient,
  ownerId: string,
  attachmentId: string,
): Promise<{ url?: string; error?: string }> {
  if (!uuidPattern.test(attachmentId)) return { error: attachmentErrors.unavailable };

  const loaded = await (client.from("message_attachments") as unknown as AttachmentRowQuery)
    .select("id,user_id,storage_path,original_name,message_id")
    .eq("id", attachmentId)
    .maybeSingle();
  if (schemaUnavailable(loaded.error)) return { error: attachmentsUnavailable };
  if (loaded.error) {
    logError("attachment.download.failed", { code: operationalCodes.attachmentSaveFailed, stage: "load" });
    return { error: attachmentErrors.saveFailed };
  }
  const row = loaded.data as {
    id: string;
    user_id: string;
    storage_path: string | null;
    original_name: string;
    message_id: string | null;
  } | null;
  // RLS already scopes the select; double-check owner and require a sent row with durable bytes.
  if (!row || row.user_id !== ownerId || !row.message_id || !row.storage_path) return { error: attachmentErrors.unavailable };
  if (!row.storage_path.startsWith(`${ownerId}/attachments/${attachmentId}/`)) return { error: attachmentErrors.unavailable };

  const signed = await client.storage.from(CHAT_ATTACHMENTS_BUCKET).createSignedUrl(
    row.storage_path,
    ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS,
    { download: row.original_name },
  );
  if (signed.error || !signed.data?.signedUrl) {
    logError("attachment.download.failed", { code: operationalCodes.attachmentSaveFailed, stage: "sign" });
    return { error: attachmentErrors.unavailable };
  }
  return { url: signed.data.signedUrl };
}

export async function initAttachmentUpload(
  client: AttachmentUploadClient,
  ownerId: string,
  file: { name: string; size: number; type: string },
  now = Date.now(),
): Promise<{ data?: UploadInitTicket; error?: string }> {
  const checked = checkAttachmentFile(file);
  if ("error" in checked) return { error: checked.error };

  await reconcileAbandonedAttachmentUploads(client, ownerId, now);

  const draftCount = await client.from("message_attachments").select("id", { count: "exact", head: true }).is("message_id", null);
  if (schemaUnavailable(draftCount.error)) return { error: attachmentsUnavailable };
  if (draftCount.error) {
    logError("attachment.init.failed", { code: operationalCodes.attachmentSaveFailed, stage: "count" });
    return { error: attachmentErrors.saveFailed };
  }
  if ((draftCount.count ?? 0) >= MAX_DRAFT_ATTACHMENTS) return { error: tooManyDrafts };

  const uploadId = randomUUID();
  const path = buildStagingPath(ownerId, uploadId, checked.extension);
  const mimeType = ATTACHMENT_TYPES[checked.extension].mime;
  const expiresAt = new Date(now + ATTACHMENT_UPLOAD_SESSION_TTL_MS).toISOString();

  const inserted = await sessions(client).insert({
    id: uploadId,
    user_id: ownerId,
    storage_path: path,
    original_name: checked.name,
    mime_type: mimeType,
    declared_size: file.size,
    expires_at: expiresAt,
  }).select("id").maybeSingle();
  if (schemaUnavailable(inserted.error)) return { error: attachmentsUnavailable };
  if (inserted.error || !inserted.data) {
    logError("attachment.init.failed", { code: operationalCodes.attachmentSaveFailed, stage: "insert" });
    return { error: attachmentErrors.saveFailed };
  }

  const signed = await client.storage.from(CHAT_ATTACHMENT_STAGING_BUCKET).createSignedUploadUrl(path);
  if (signed.error || !signed.data?.token) {
    await Promise.resolve(sessions(client).delete().eq("id", uploadId)).then(() => undefined, () => undefined);
    logError("attachment.init.failed", { code: operationalCodes.attachmentSaveFailed, stage: "sign" });
    return { error: attachmentErrors.saveFailed };
  }

  return {
    data: {
      uploadId,
      path: signed.data.path || path,
      token: signed.data.token,
      bucket: CHAT_ATTACHMENT_STAGING_BUCKET,
      tusEndpoint: tusSignedEndpoint(),
      contentType: mimeType,
    },
  };
}

// Reads one image or scanned PDF through the metered vision reader (charged once, refunded on failure).
export type FinalizeAttachmentOptions = {
  read?: (file: { kind: "image" | "pdf"; mimeType: string; filename: string; bytes: Uint8Array; sourceKey: string }) => Promise<MeteredReadResult>;
};

export async function finalizeAttachmentUpload(
  client: AttachmentUploadClient,
  ownerId: string,
  uploadId: string,
  now = Date.now(),
  options: FinalizeAttachmentOptions = {},
): Promise<{ data?: AttachmentSummary; error?: string; status?: number }> {
  if (!uuidPattern.test(uploadId)) return { error: attachmentErrors.saveFailed };

  const loaded = await sessions(client).select("id,user_id,storage_path,original_name,mime_type,declared_size,expires_at").eq("id", uploadId).maybeSingle();
  if (schemaUnavailable(loaded.error)) return { error: attachmentsUnavailable };
  if (loaded.error) {
    logError("attachment.finalize.failed", { code: operationalCodes.attachmentSaveFailed, stage: "session" });
    return { error: attachmentErrors.saveFailed };
  }
  const session = loaded.data as SessionRow | null;
  if (!session || session.user_id !== ownerId) return { error: attachmentErrors.unavailable };
  if (Date.parse(session.expires_at) <= now) {
    await removeStaging(client, session.storage_path);
    await Promise.resolve(sessions(client).delete().eq("id", uploadId)).then(() => undefined, () => undefined);
    return { error: attachmentErrors.unavailable };
  }
  if (!session.storage_path.startsWith(`${ownerId}/`)) {
    await Promise.resolve(sessions(client).delete().eq("id", uploadId)).then(() => undefined, () => undefined);
    return { error: attachmentErrors.saveFailed };
  }

  const downloaded = await client.storage.from(CHAT_ATTACHMENT_STAGING_BUCKET).download(session.storage_path);
  if (downloaded.error || !downloaded.data) {
    await Promise.resolve(sessions(client).delete().eq("id", uploadId)).then(() => undefined, () => undefined);
    return { error: attachmentErrors.unavailable };
  }

  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const dropStaging = async () => {
    await removeStaging(client, session.storage_path);
    await Promise.resolve(sessions(client).delete().eq("id", uploadId)).then(() => undefined, () => undefined);
  };
  const file = { filename: session.original_name, mimeType: session.mime_type, bytes };
  const mayNeedReading = session.mime_type === "application/pdf" || session.mime_type.startsWith("image/");

  if (!mayNeedReading) {
    // Always delete staging after read (success and failure paths).
    await dropStaging();
    if (bytes.byteLength <= 0) return { error: attachmentErrors.empty };
    if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return { error: attachmentErrors.tooLarge };
    if (bytes.byteLength !== session.declared_size) return { error: attachmentErrors.saveFailed };
    const named = attachmentName(session.original_name);
    if ("error" in named) return { error: named.error };
    // extractAttachment (inside saveDraftAttachment) re-checks type/bytes; text capped at 24k chars.
    return saveDraftAttachment(client, ownerId, file, now);
  }

  // An image or PDF may need a paid read. Staging and session stay until the draft is saved, so a failed read can be retried.
  const rejected = async (error: string) => { await dropStaging(); return { error }; };
  if (bytes.byteLength <= 0) return rejected(attachmentErrors.empty);
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return rejected(attachmentErrors.tooLarge);
  if (bytes.byteLength !== session.declared_size) return rejected(attachmentErrors.saveFailed);
  const named = attachmentName(session.original_name);
  if ("error" in named) return rejected(named.error);
  const checked = await extractAttachment(file);
  if ("error" in checked) return rejected(checked.error);
  if (!("needsReading" in checked)) {
    await dropStaging();
    return saveDraftAttachment(client, ownerId, file, now, undefined, checked);
  }

  if (!options.read) return { error: "Reading images isn't available right now.", status: 503 };
  // Name, size and bytes were checked above; check the draft limit too, so a read that is charged can't then fail at save.
  const capacity = await checkDraftCapacity(client, ownerId, now);
  if (capacity.error) return capacity;
  const read = await options.read({ kind: checked.needsReading.kind, mimeType: checked.needsReading.mimeType, filename: session.original_name, bytes, sourceKey: `upload:${uploadId}` });
  if (!read.ok) return { error: read.error, status: read.status };
  // shortcut: a rare storage or insert failure after a good read is retried with a second read and charge, add reuse of the complete run if it shows up.
  const saved = await saveDraftAttachment(client, ownerId, file, now, { text: read.text, truncated: read.truncated });
  if (saved.data) await dropStaging();
  return saved;
}

export async function cancelAttachmentUpload(client: AttachmentUploadClient, ownerId: string, uploadId: string): Promise<{ error?: string }> {
  if (!uuidPattern.test(uploadId)) return { error: attachmentErrors.saveFailed };
  const loaded = await sessions(client).select("id,user_id,storage_path").eq("id", uploadId).maybeSingle();
  if (loaded.error && !schemaUnavailable(loaded.error)) return { error: attachmentErrors.saveFailed };
  const session = loaded.data as Pick<SessionRow, "id" | "user_id" | "storage_path"> | null;
  if (!session || session.user_id !== ownerId) return {};
  await removeStaging(client, session.storage_path);
  await Promise.resolve(sessions(client).delete().eq("id", uploadId)).then(() => undefined, () => undefined);
  return {};
}

/** @deprecated Prefer initAttachmentUpload */
export const createAttachmentUploadSession = initAttachmentUpload;
/** @deprecated Prefer finalizeAttachmentUpload */
export const confirmAttachmentUpload = finalizeAttachmentUpload;
/** @deprecated Prefer cancelAttachmentUpload */
export const abortAttachmentUpload = cancelAttachmentUpload;
