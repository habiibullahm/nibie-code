import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, modelOptions } = vi.hoisted(() => ({ createClient: vi.fn(), modelOptions: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
vi.mock("@/lib/ai/registry", () => ({ getModelOptions: modelOptions }));
vi.mock("@/lib/attachments/extract", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/attachments/extract")>();
  return { ...actual, extractAttachment: vi.fn(actual.extractAttachment) };
});

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "sb_publishable_test_key_not_secret";

import { POST as retiredMultipart } from "../../app/api/chat/attachments/route";
import { POST as uploadInit } from "../../app/api/chat/attachments/upload-init/route";
import { POST as finalizeUpload } from "../../app/api/chat/attachments/finalize/route";
import { DELETE } from "../../app/api/chat/attachments/[attachmentId]/route";
import { GET as downloadAttachment } from "../../app/api/chat/attachments/[attachmentId]/download/route";
import { GET as readingAttachment } from "../../app/api/chat/attachments/[attachmentId]/reading/route";
import { addUserMessageAction, startConversationAction } from "../../app/actions/chat";
import { CHAT_ATTACHMENTS_BUCKET, MAX_ATTACHMENT_BYTES } from "../../lib/attachments/limits";
import { tooManyDrafts } from "../../lib/attachments/service";
import { finalizeAttachmentUpload, type AttachmentUploadClient } from "../../lib/attachments/storage";
import type { MeteredReadResult } from "../../lib/files/metered-read";
import { attachmentErrors } from "../../lib/attachments/rules";
import { extractAttachment } from "../../lib/attachments/extract";
import { buildPdf } from "../fixtures/attachments/pdf";

const owner = "7c1f8a52-4f61-4d7e-9a3e-1b2c3d4e5f60";
const stranger = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const conversation = "5e9bdcca-9205-4fea-a773-13952bb78c44";
const message = "b79e56e1-b479-46f4-97d3-30b2e22be90e";
const attachmentId = "a1b2c3d4-0000-4000-8000-000000000001";
const uploadId = "c0ffee00-0000-4000-8000-000000000099";
const signedIn = { getClaims: async () => ({ data: { claims: { sub: owner } }, error: null }) };
const stagingPath = `${owner}/drafts/${uploadId}/${uploadId}.txt`;

function table(results: unknown[], calls: unknown[][]) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "is", "lt", "insert", "delete", "order", "limit"]) {
    builder[method] = (...args: unknown[]) => { calls.push([method, ...args]); return builder; };
  }
  const next = () => Promise.resolve(results.shift() ?? { data: null, error: null });
  builder.maybeSingle = next;
  builder.single = next;
  builder.then = (resolve: (value: unknown) => unknown) => next().then(resolve);
  return builder;
}

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function sessionClient(options: {
  fromResults?: Record<string, unknown[]>;
  signed?: { data: { signedUrl: string; token: string; path: string } | null; error: unknown };
  signedDownload?: { data: { signedUrl: string } | null; error: unknown };
  download?: { data: Blob | null; error: unknown };
  uploadError?: unknown;
  removeError?: unknown;
  calls?: unknown[][];
} = {}) {
  const calls = options.calls ?? [];
  const queues = options.fromResults ?? {};
  const storage = {
    createSignedUploadUrl: vi.fn(async () => options.signed ?? { data: { signedUrl: "https://storage.example/sign", token: "tok", path: stagingPath }, error: null }),
    createSignedUrl: vi.fn(async () => options.signedDownload ?? { data: { signedUrl: "https://storage.example/download?token=1" }, error: null }),
    download: vi.fn(async () => options.download ?? { data: new Blob(["hello"]), error: null }),
    upload: vi.fn(async () => ({ error: options.uploadError ?? null })),
    remove: vi.fn(async (paths: string[]) => { calls.push(["storage.remove", paths]); return { data: null, error: options.removeError ?? null }; }),
  };
  return {
    auth: signedIn,
    from: (name: string) => {
      calls.push(["from", name]);
      return table(queues[name] ?? [], calls);
    },
    storage: { from: (bucket: string) => { calls.push(["storage.from", bucket]); return storage; } },
    _storage: storage,
    _calls: calls,
  };
}

describe("POST /api/chat/attachments (retired multipart)", () => {
  it("returns 410 so clients use upload-init → TUS → finalize", async () => {
    const response = await retiredMultipart();
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("upload-init") });
  });
});

describe("POST /api/chat/attachments/upload-init", () => {
  beforeEach(() => { createClient.mockReset(); });

  it("requires a session and a same-origin request", async () => {
    createClient.mockResolvedValue({ auth: { getClaims: async () => ({ data: null, error: new Error("none") }) }, from: vi.fn(), storage: { from: vi.fn() } });
    expect((await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "a.txt", size: 1, type: "text/plain" }))).status).toBe(401);
    const from = vi.fn();
    createClient.mockResolvedValue({ auth: signedIn, from, storage: { from: vi.fn() } });
    expect((await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "a.txt", size: 1, type: "text/plain" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it("never lets a request name an owner, message, conversation, or storage path", async () => {
    const from = vi.fn();
    createClient.mockResolvedValue({ auth: signedIn, from, storage: { from: vi.fn() } });
    for (const field of ["user_id", "message_id", "conversation_id", "extracted_text", "path", "storage_path"]) {
      const response = await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "a.txt", size: 1, type: "text/plain", [field]: "someone-else" }));
      expect(response.status).toBe(400);
    }
    expect(from).not.toHaveBeenCalled();
  });

  it("rejects images, unsupported files and oversized uploads before signing", async () => {
    const client = sessionClient();
    createClient.mockResolvedValue(client);
    const image = await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "anim.gif", size: 10, type: "image/gif" }));
    expect(image.status).toBe(400);
    expect(await image.json()).toEqual({ error: attachmentErrors.image });
    expect((await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "tool.exe", size: 10, type: "" }))).status).toBe(400);
    const tooLarge = await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "a.txt", size: MAX_ATTACHMENT_BYTES + 1, type: "text/plain" }));
    expect(tooLarge.status).toBe(413);
    expect(client._storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it("returns a TUS signed-upload ticket without buffering file bytes", async () => {
    const calls: unknown[][] = [];
    const resultsByTable: Record<string, unknown[]> = {
      attachment_upload_sessions: [
        { data: [], error: null },
        { data: { id: uploadId }, error: null },
      ],
      message_attachments: [
        { data: null, error: null },
        { data: null, error: null, count: 0 },
      ],
    };
    const client = sessionClient({ fromResults: resultsByTable, calls });
    createClient.mockResolvedValue(client);

    const response = await uploadInit(jsonRequest("http://localhost/api/chat/attachments/upload-init", { name: "notes.txt", size: 12, type: "text/plain" }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.upload).toMatchObject({
      token: "tok",
      bucket: "chat-attachment-staging",
      tusEndpoint: "https://example.supabase.co/storage/v1/upload/resumable/sign",
      contentType: "text/plain",
    });
    expect(body.upload.uploadId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body.upload.path).toMatch(new RegExp(`^${owner}/drafts/`));
    expect(body.upload).not.toHaveProperty("signedUrl");
    expect(client._storage.createSignedUploadUrl).toHaveBeenCalledOnce();
    expect(calls).toContainEqual(["storage.from", "chat-attachment-staging"]);
    expect(JSON.stringify(body)).not.toContain("extracted");
  });
});

describe("POST /api/chat/attachments/finalize", () => {
  beforeEach(() => { createClient.mockReset(); });

  it("downloads staging bytes, persists the original, saves extracted text, and removes staging", async () => {
    const text = "The internal codename for this test document is Cedar Harbor.";
    const size = new TextEncoder().encode(text).byteLength;
    const calls: unknown[][] = [];
    const resultsByTable: Record<string, unknown[]> = {
      attachment_upload_sessions: [
        {
          data: {
            id: uploadId,
            user_id: owner,
            storage_path: stagingPath,
            original_name: "attachment-a.txt",
            mime_type: "text/plain",
            declared_size: size,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
          error: null,
        },
        { data: null, error: null },
      ],
      message_attachments: [
        { data: [], error: null },
        { data: null, error: null, count: 0 },
        { data: { id: attachmentId, original_name: "attachment-a.txt", mime_type: "text/plain", size_bytes: size, truncated: false, page_count: null }, error: null },
      ],
    };
    const client = sessionClient({
      fromResults: resultsByTable,
      calls,
      download: { data: new Blob([text]), error: null },
    });
    createClient.mockResolvedValue(client);

    const response = await finalizeUpload(jsonRequest("http://localhost/api/chat/attachments/finalize", { uploadId }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toEqual({ attachment: { id: attachmentId, name: "attachment-a.txt", mimeType: "text/plain", sizeBytes: size, truncated: false, pageCount: null, readBy: "text" } });
    expect(JSON.stringify(body)).not.toContain("Cedar Harbor");
    expect(client._storage.download).toHaveBeenCalledWith(stagingPath);
    expect(client._storage.upload).toHaveBeenCalled();
    expect(calls).toContainEqual(["storage.from", CHAT_ATTACHMENTS_BUCKET]);
    expect(client._storage.remove).toHaveBeenCalledWith([stagingPath]);
    const insert = calls.find((call) => call[0] === "insert" && typeof call[1] === "object" && call[1] && "extracted_text" in (call[1] as object))![1] as Record<string, unknown>;
    expect(insert.extracted_text).toBe(text);
    expect(insert.storage_path).toMatch(new RegExp(`^${owner}/attachments/[0-9a-f-]+/[0-9a-f-]+\\.txt$`));
    expect(insert).not.toHaveProperty("message_id");
  });

  it("rejects a size mismatch and still deletes staging", async () => {
    const resultsByTable: Record<string, unknown[]> = {
      attachment_upload_sessions: [
        {
          data: {
            id: uploadId,
            user_id: owner,
            storage_path: stagingPath,
            original_name: "attachment-a.txt",
            mime_type: "text/plain",
            declared_size: 999,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
          error: null,
        },
        { data: null, error: null },
      ],
    };
    const client = sessionClient({
      fromResults: resultsByTable,
      download: { data: new Blob(["short"]), error: null },
    });
    createClient.mockResolvedValue(client);
    const response = await finalizeUpload(jsonRequest("http://localhost/api/chat/attachments/finalize", { uploadId }));
    expect(response.status).toBe(503);
    expect(client._storage.remove).toHaveBeenCalledWith([stagingPath]);
  });

  it("rejects cross-account session ownership", async () => {
    const resultsByTable: Record<string, unknown[]> = {
      attachment_upload_sessions: [
        {
          data: {
            id: uploadId,
            user_id: stranger,
            storage_path: `${stranger}/drafts/${uploadId}/${uploadId}.txt`,
            original_name: "attachment-a.txt",
            mime_type: "text/plain",
            declared_size: 5,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
          error: null,
        },
      ],
    };
    const client = sessionClient({ fromResults: resultsByTable });
    createClient.mockResolvedValue(client);
    const response = await finalizeUpload(jsonRequest("http://localhost/api/chat/attachments/finalize", { uploadId }));
    expect(response.status).toBe(409);
    expect(client._storage.download).not.toHaveBeenCalled();
  });

  it("rejects non-text bytes after download and cleans staging", async () => {
    const bytes = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a);
    const resultsByTable: Record<string, unknown[]> = {
      attachment_upload_sessions: [
        {
          data: {
            id: uploadId,
            user_id: owner,
            storage_path: stagingPath,
            original_name: "notes.txt",
            mime_type: "text/plain",
            declared_size: bytes.byteLength,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
          error: null,
        },
        { data: null, error: null },
      ],
    };
    const client = sessionClient({
      fromResults: resultsByTable,
      download: { data: new Blob([bytes]), error: null },
    });
    createClient.mockResolvedValue(client);
    const response = await finalizeUpload(jsonRequest("http://localhost/api/chat/attachments/finalize", { uploadId }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: attachmentErrors.notText });
    expect(client._storage.remove).toHaveBeenCalledWith([stagingPath]);
  });

  it("cancels a staging upload without creating a draft", async () => {
    const calls: unknown[][] = [];
    const resultsByTable: Record<string, unknown[]> = {
      attachment_upload_sessions: [
        { data: { id: uploadId, user_id: owner, storage_path: stagingPath }, error: null },
        { data: null, error: null },
      ],
    };
    const client = sessionClient({ fromResults: resultsByTable, calls });
    createClient.mockResolvedValue(client);
    const response = await finalizeUpload(jsonRequest("http://localhost/api/chat/attachments/finalize", { uploadId, cancel: true }));
    expect(response.status).toBe(200);
    expect(client._storage.download).not.toHaveBeenCalled();
    expect(client._storage.remove).toHaveBeenCalledWith([stagingPath]);
    expect(calls.some((call) => call[0] === "insert")).toBe(false);
  });
});

describe("finalizeAttachmentUpload for an image", () => {
  const imageUpload = "c0ffee00-0000-4000-8000-0000000000aa";
  const pngBytes = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4);
  const imagePath = `${owner}/drafts/${imageUpload}/${imageUpload}.png`;
  const sessionRow = (bytes: Uint8Array = pngBytes, name = "shot.png") => ({
    data: { id: imageUpload, user_id: owner, storage_path: imagePath, original_name: name, mime_type: "image/png", declared_size: bytes.byteLength, expires_at: new Date(Date.now() + 60_000).toISOString() },
    error: null,
  });
  const savedRow = { id: attachmentId, original_name: "shot.png", mime_type: "image/png", size_bytes: pngBytes.byteLength, truncated: false, page_count: null, read_by: "vision" };
  const capacityQueue = () => [{ data: [], error: null }, { data: null, error: null, count: 0 }];
  // Draft limit check before the read, then the same check and the insert at save.
  const saveQueue = () => [...capacityQueue(), ...capacityQueue(), { data: savedRow, error: null }];
  const asUpload = (client: ReturnType<typeof sessionClient>) => client as unknown as AttachmentUploadClient;
  const finalize = (client: ReturnType<typeof sessionClient>, read: (file: never) => Promise<MeteredReadResult>) =>
    finalizeAttachmentUpload(asUpload(client), owner, imageUpload, Date.now(), { read: read as never });

  it("stores the reader's text with read_by vision, then removes staging", async () => {
    const calls: unknown[][] = [];
    const client = sessionClient({
      calls,
      fromResults: { attachment_upload_sessions: [sessionRow(), { data: null, error: null }], message_attachments: saveQueue() },
      download: { data: new Blob([pngBytes]), error: null },
    });
    const read = vi.fn(async (): Promise<MeteredReadResult> => ({ ok: true, text: "Quarterly totals: 42", truncated: true }));
    const result = await finalize(client, read);
    expect(result.error).toBeUndefined();
    expect(result.data).toMatchObject({ id: attachmentId, mimeType: "image/png", pageCount: null, readBy: "vision" });
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ kind: "image", mimeType: "image/png", filename: "shot.png", sourceKey: `upload:${imageUpload}` }));
    const insertIndex = calls.findIndex((call) => call[0] === "insert" && typeof call[1] === "object" && call[1] && "extracted_text" in (call[1] as object));
    const insert = calls[insertIndex][1] as Record<string, unknown>;
    expect(insert).toMatchObject({ extracted_text: "Quarterly totals: 42", truncated: true, read_by: "vision", mime_type: "image/png", page_count: null });
    expect(calls.findIndex((call) => call[0] === "storage.remove")).toBeGreaterThan(insertIndex);
    expect(client._storage.remove).toHaveBeenCalledWith([imagePath]);
    expect(JSON.stringify(result)).not.toContain("Quarterly totals");
  });

  it("parses a text-layer PDF once and saves it as a text read", async () => {
    const pdfUpload = "c0ffee00-0000-4000-8000-0000000000bb";
    const pdfBytes = buildPdf([["Launch window: Tuesday morning, with enough characters per page to count as text."]]);
    const row = { data: { id: pdfUpload, user_id: owner, storage_path: `${owner}/drafts/${pdfUpload}/${pdfUpload}.pdf`, original_name: "spec.pdf", mime_type: "application/pdf", declared_size: pdfBytes.byteLength, expires_at: new Date(Date.now() + 60_000).toISOString() }, error: null };
    const calls: unknown[][] = [];
    const client = sessionClient({
      calls,
      fromResults: { attachment_upload_sessions: [row, { data: null, error: null }], message_attachments: [...capacityQueue(), { data: { ...savedRow, original_name: "spec.pdf", mime_type: "application/pdf", page_count: 1, read_by: "text" }, error: null }] },
      download: { data: new Blob([new Uint8Array(pdfBytes)]), error: null },
    });
    const read = vi.fn();
    vi.mocked(extractAttachment).mockClear();
    const result = await finalizeAttachmentUpload(asUpload(client), owner, pdfUpload, Date.now(), { read: read as never });
    expect(result.data).toMatchObject({ mimeType: "application/pdf", readBy: "text" });
    expect(extractAttachment).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    const insert = calls.find((call) => call[0] === "insert" && typeof call[1] === "object" && call[1] && "extracted_text" in (call[1] as object))![1] as Record<string, unknown>;
    expect(insert).toMatchObject({ read_by: "text", page_count: 1 });
  });

  it("returns the read error and keeps staging and the session, so a second finalize can succeed", async () => {
    const calls: unknown[][] = [];
    const client = sessionClient({
      calls,
      fromResults: { attachment_upload_sessions: [sessionRow(), sessionRow(), { data: null, error: null }], message_attachments: [...capacityQueue(), ...saveQueue()] },
      download: { data: new Blob([pngBytes]), error: null },
    });
    const failing = vi.fn(async (): Promise<MeteredReadResult> => ({ ok: false, error: "Reading that file took too long. Please try again.", status: 504 }));
    expect(await finalize(client, failing)).toEqual({ error: "Reading that file took too long. Please try again.", status: 504 });
    expect(client._storage.remove).not.toHaveBeenCalled();
    expect(calls.some((call) => call[0] === "delete")).toBe(false);
    expect(calls.some((call) => call[0] === "insert")).toBe(false);

    const succeeding = vi.fn(async (): Promise<MeteredReadResult> => ({ ok: true, text: "Hello", truncated: false }));
    const second = await finalize(client, succeeding);
    expect(second.data).toMatchObject({ readBy: "vision" });
    expect(client._storage.remove).toHaveBeenCalledWith([imagePath]);
  });

  it("refuses at the draft limit before reading or charging, and keeps staging", async () => {
    const client = sessionClient({
      fromResults: { attachment_upload_sessions: [sessionRow()], message_attachments: [{ data: [], error: null }, { data: null, error: null, count: 20 }] },
      download: { data: new Blob([pngBytes]), error: null },
    });
    const read = vi.fn(async (): Promise<MeteredReadResult> => ({ ok: true, text: "x", truncated: false }));
    expect(await finalize(client, read)).toEqual({ error: tooManyDrafts });
    expect(read).not.toHaveBeenCalled();
    expect(client._storage.remove).not.toHaveBeenCalled();
    expect(client._storage.upload).not.toHaveBeenCalled();
  });

  it("keeps staging when the weekly limit refuses the read", async () => {
    const client = sessionClient({
      fromResults: { attachment_upload_sessions: [sessionRow()] },
      download: { data: new Blob([pngBytes]), error: null },
    });
    const refused = vi.fn(async (): Promise<MeteredReadResult> => ({ ok: false, error: "You've used this week's credits.", status: 429 }));
    expect(await finalize(client, refused)).toEqual({ error: "You've used this week's credits.", status: 429 });
    expect(client._storage.remove).not.toHaveBeenCalled();
    expect(client._storage.upload).not.toHaveBeenCalled();
  });

  it("rejects a spoofed image before any read, and removes staging", async () => {
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46);
    const client = sessionClient({
      fromResults: { attachment_upload_sessions: [sessionRow(jpeg), { data: null, error: null }] },
      download: { data: new Blob([jpeg]), error: null },
    });
    const read = vi.fn(async (): Promise<MeteredReadResult> => ({ ok: true, text: "x", truncated: false }));
    expect(await finalize(client, read)).toEqual({ error: attachmentErrors.image });
    expect(read).not.toHaveBeenCalled();
    expect(client._storage.remove).toHaveBeenCalledWith([imagePath]);
  });

  it("refuses to read when no reader is wired", async () => {
    const client = sessionClient({
      fromResults: { attachment_upload_sessions: [sessionRow()] },
      download: { data: new Blob([pngBytes]), error: null },
    });
    const result = await finalizeAttachmentUpload(asUpload(client), owner, imageUpload);
    expect(result.error).toBe("Reading images isn't available right now.");
    expect(client._storage.remove).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/chat/attachments/[attachmentId]", () => {
  beforeEach(() => { createClient.mockReset(); });

  it("removes only the owner's unsent draft and its durable object", async () => {
    const calls: unknown[][] = [];
    const durablePath = `${owner}/attachments/${attachmentId}/${attachmentId}.txt`;
    const client = sessionClient({
      calls,
      fromResults: {
        message_attachments: [
          { data: { id: attachmentId, storage_path: durablePath }, error: null },
          { data: { id: attachmentId }, error: null },
        ],
      },
    });
    createClient.mockResolvedValue(client);
    const request = new Request(`http://localhost/api/chat/attachments/${attachmentId}`, { method: "DELETE" });
    const response = await DELETE(request, { params: Promise.resolve({ attachmentId }) });
    expect(response.status).toBe(200);
    expect(calls).toContainEqual(["storage.from", CHAT_ATTACHMENTS_BUCKET]);
    expect(client._storage.remove).toHaveBeenCalledWith([durablePath]);
    expect(calls).toContainEqual(["delete"]);
    expect(calls).toContainEqual(["eq", "id", attachmentId]);
    expect(calls).toContainEqual(["is", "message_id", null]);
    expect((await DELETE(request, { params: Promise.resolve({ attachmentId: "../x" }) })).status).toBe(400);
  });
});

describe("GET /api/chat/attachments/[attachmentId]/download", () => {
  beforeEach(() => { createClient.mockReset(); });

  it("requires a session", async () => {
    createClient.mockResolvedValue({ auth: { getClaims: async () => ({ data: null, error: new Error("none") }) }, from: vi.fn(), storage: { from: vi.fn() } });
    const response = await downloadAttachment(new Request(`http://localhost/api/chat/attachments/${attachmentId}/download`), { params: Promise.resolve({ attachmentId }) });
    expect(response.status).toBe(401);
  });

  it("redirects the owner to a short-lived signed URL for a sent attachment", async () => {
    const durablePath = `${owner}/attachments/${attachmentId}/${attachmentId}.txt`;
    const signedUrl = "https://storage.example/download?token=abc";
    const client = sessionClient({
      fromResults: {
        message_attachments: [
          { data: { id: attachmentId, user_id: owner, storage_path: durablePath, original_name: "attachment-a.txt", message_id: message }, error: null },
        ],
      },
      signedDownload: { data: { signedUrl }, error: null },
    });
    createClient.mockResolvedValue(client);
    const response = await downloadAttachment(new Request(`http://localhost/api/chat/attachments/${attachmentId}/download`), { params: Promise.resolve({ attachmentId }) });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(signedUrl);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(client._storage.createSignedUrl).toHaveBeenCalledWith(durablePath, 60, { download: "attachment-a.txt" });
    expect(client._calls).toContainEqual(["storage.from", CHAT_ATTACHMENTS_BUCKET]);
  });

  it("refuses a non-owner, draft, or missing durable original with the same unavailable response", async () => {
    for (const row of [
      null,
      { id: attachmentId, user_id: stranger, storage_path: `${stranger}/attachments/${attachmentId}/${attachmentId}.txt`, original_name: "x.txt", message_id: message },
      { id: attachmentId, user_id: owner, storage_path: `${owner}/attachments/${attachmentId}/${attachmentId}.txt`, original_name: "x.txt", message_id: null },
      { id: attachmentId, user_id: owner, storage_path: null, original_name: "x.txt", message_id: message },
    ]) {
      const client = sessionClient({ fromResults: { message_attachments: [{ data: row, error: null }] } });
      createClient.mockResolvedValue(client);
      const response = await downloadAttachment(new Request(`http://localhost/api/chat/attachments/${attachmentId}/download`), { params: Promise.resolve({ attachmentId }) });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: attachmentErrors.unavailable });
      expect(client._storage.createSignedUrl).not.toHaveBeenCalled();
    }
  });
});

describe("GET /api/chat/attachments/[attachmentId]/reading", () => {
  beforeEach(() => { createClient.mockReset(); });
  const call = (id = attachmentId) => readingAttachment(new Request(`http://localhost/api/chat/attachments/${id}/reading`), { params: Promise.resolve({ attachmentId: id }) });

  it("returns the stored transcription to the owner, uncached, selecting only vision rows", async () => {
    const calls: unknown[][] = [];
    createClient.mockResolvedValue(sessionClient({ calls, fromResults: { message_attachments: [{ data: { extracted_text: "Board: ship Friday", truncated: true }, error: null }] } }));
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "Board: ship Friday", truncated: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(calls).toContainEqual(["eq", "read_by", "vision"]);
    expect(calls).toContainEqual(["eq", "id", attachmentId]);
  });

  it("answers 404 unavailable for a text-read, missing, or other owner's attachment", async () => {
    createClient.mockResolvedValue(sessionClient({ fromResults: { message_attachments: [{ data: null, error: null }] } }));
    const response = await call();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: attachmentErrors.unavailable });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("requires a session and a valid id", async () => {
    createClient.mockResolvedValue({ auth: { getClaims: async () => ({ data: null, error: new Error("none") }) }, from: vi.fn() });
    expect((await call()).status).toBe(401);
    createClient.mockResolvedValue(sessionClient());
    expect((await call("not-a-uuid")).status).toBe(400);
  });
});

describe("sending a message with attachments", () => {
  beforeEach(() => { createClient.mockReset(); modelOptions.mockReset().mockReturnValue({ models: [{ id: "Balanced" }] }); });
  // The conversation read that keeps attachments out of temporary chats.
  const conversationRead = (temporaryExpiresAt: string | null) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { temporary_expires_at: temporaryExpiresAt }, error: null }) }) }) });

  it("saves the message and links its attachments in one call, and keeps plain messages on the existing call", async () => {
    const rpc = vi.fn(() => ({ single: async () => ({ data: { id: message, position: 3 }, error: null }) }));
    createClient.mockResolvedValue({ auth: signedIn, rpc, from: () => conversationRead(null) });
    await expect(addUserMessageAction(conversation, "What is the codename?", message, [], [attachmentId])).resolves.toEqual({ data: { id: message, position: 3 } });
    expect(rpc).toHaveBeenLastCalledWith("append_user_message_with_attachments", { p_conversation_id: conversation, p_message_id: message, p_content: "What is the codename?", p_attachment_ids: [attachmentId] });
    await addUserMessageAction(conversation, "Plain", message, []);
    expect(rpc).toHaveBeenLastCalledWith("append_user_message", { p_conversation_id: conversation, p_message_id: message, p_content: "Plain" });
  });

  it("refuses malformed or duplicate attachment ids before opening a client", async () => {
    await expect(addUserMessageAction(conversation, "x", message, [], [attachmentId, attachmentId])).resolves.toEqual({ error: attachmentErrors.tooMany });
    await expect(addUserMessageAction(conversation, "x", message, [], ["not-an-id"])).resolves.toEqual({ error: attachmentErrors.tooMany });
    await expect(startConversationAction("Balanced", message, "x", null, Array.from({ length: 4 }, () => crypto.randomUUID()))).resolves.toEqual({ error: attachmentErrors.tooMany });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("reports an attachment that can no longer be claimed, and a new conversation is not left behind", async () => {
    const rpc = vi.fn(() => ({ single: async () => ({ data: null, error: { code: "PT409", message: "Attachment unavailable." } }) }));
    const removed: unknown[] = [];
    const conversations = {
      ...conversationRead(null),
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: conversation, title: "New chat", selected_model: "Balanced", room_id: null, created_at: "", updated_at: "" }, error: null }) }) }),
      delete: () => ({ eq: (column: string, value: string) => { removed.push([column, value]); return Promise.resolve({ error: null }); } }),
    };
    createClient.mockResolvedValue({ auth: signedIn, rpc, from: () => conversations });
    await expect(startConversationAction("Balanced", message, "What is the codename?", null, [attachmentId])).resolves.toEqual({ error: attachmentErrors.unavailable });
    expect(removed).toEqual([["id", conversation]]);
    rpc.mockImplementation(() => ({ single: async () => ({ data: null, error: { code: "PT413", message: "too large" } }) }));
    await expect(addUserMessageAction(conversation, "x", message, [], [attachmentId])).resolves.toEqual({ error: attachmentErrors.totalTooLarge });
  });

  it("keeps attachments out of temporary chats, whose files would outlive them", async () => {
    const rpc = vi.fn();
    createClient.mockResolvedValue({ auth: signedIn, rpc, from: () => conversationRead("2026-10-14T09:00:00.000Z") });
    await expect(addUserMessageAction(conversation, "x", message, [], [attachmentId])).resolves.toEqual({ error: "Files can't be attached to a temporary chat." });
    await expect(startConversationAction("Balanced", message, "x", null, [attachmentId], true)).resolves.toEqual({ error: "Files can't be attached to a temporary chat." });
    expect(rpc).not.toHaveBeenCalled();
  });
});
