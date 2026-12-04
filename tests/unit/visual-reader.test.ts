import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readVisualFile } from "../../lib/files/visual-reader";

const enc = new TextEncoder();
function sse(deltas: string[], usage: object | null = { prompt_tokens: 1200, completion_tokens: 80, total_tokens: 1280 }, finishReason = "stop") {
  const lines = deltas.map((text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
  lines.push(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finishReason }] })}\n\n`);
  if (usage) lines.push(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
  lines.push("data: [DONE]\n\n");
  return new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(enc.encode(lines.join(""))); c.close(); } }), { status: 200 });
}
function stubFetch(response: () => Response) {
  const fetchMock = vi.fn(async () => response());
  vi.stubGlobal("fetch", fetchMock);
  const body = () => JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
  return { fetchMock, body };
}
function configure() { vi.stubEnv("OPENAI_API_KEY", "openai-key"); vi.stubEnv("OPENAI_BASE_URL", ""); vi.stubEnv("OPENAI_MODEL_BALANCED", ""); vi.stubEnv("OPENAI_MODEL_VISION", ""); vi.stubEnv("OPENAI_BALANCED_REASONING_EFFORT", ""); }
const png = { kind: "image" as const, mimeType: "image/png", filename: "a.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) };
const pdf = { kind: "pdf" as const, mimeType: "application/pdf", filename: "scan.pdf", bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) };

describe("readVisualFile", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("sends an image part with low reasoning, an 8000 completion cap, the vision model and no temperature", async () => {
    configure(); vi.stubEnv("OPENAI_MODEL_VISION", "vision-model");
    const { body } = stubFetch(() => sse(["hi"]));
    await readVisualFile({ ...png, signal: new AbortController().signal });
    const sent = body();
    expect(sent.model).toBe("vision-model");
    expect(sent.reasoning_effort).toBe("low");
    expect(sent.max_completion_tokens).toBe(8000);
    expect(sent).not.toHaveProperty("max_tokens");
    expect(sent.stream).toBe(true);
    expect(sent).not.toHaveProperty("temperature");
    expect(sent.messages[0].content[1].image_url.url.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("defaults to the Balanced model id", async () => {
    configure();
    const { body } = stubFetch(() => sse(["hi"]));
    await readVisualFile({ ...png, signal: new AbortController().signal });
    expect(body().model).toBe("gpt-6-luna");
  });

  it("sends a pdf as a file part", async () => {
    configure();
    const { body } = stubFetch(() => sse(["hi"]));
    await readVisualFile({ ...pdf, signal: new AbortController().signal });
    expect(body().messages[0].content[1].file).toMatchObject({ filename: "scan.pdf" });
    expect(body().messages[0].content[1].file.file_data.startsWith("data:application/pdf;base64,")).toBe(true);
  });

  it("returns normalized text and the final usage chunk", async () => {
    configure(); stubFetch(() => sse(["# Title\r\n", "line  "]));
    const result = await readVisualFile({ ...png, signal: new AbortController().signal });
    expect(result).toEqual({ ok: true, text: "# Title\nline", truncated: false, providerCalled: true, usage: { inputTokens: 1200, outputTokens: 80, reasoningTokens: 0, totalTokens: 1280, source: "provider" } });
  });

  it("bounds 25,000 streamed chars to 24,000 and marks truncated", async () => {
    configure(); stubFetch(() => sse(["a".repeat(12_500), "a".repeat(12_500)]));
    const result = await readVisualFile({ ...png, signal: new AbortController().signal });
    expect(result.ok && result.truncated).toBe(true);
    expect(result.ok && result.text.length).toBe(24_000);
  });

  it("reports a blank result after calling the provider", async () => {
    configure(); stubFetch(() => sse(["  \n "]));
    expect(await readVisualFile({ ...png, signal: new AbortController().signal })).toMatchObject({ ok: false, error: "Nibie couldn't read any text or content in that image.", kind: "blank", providerCalled: true });
  });

  it("reports a timeout when the signal is aborted", async () => {
    configure(); stubFetch(() => sse(["late"]));
    const controller = new AbortController(); controller.abort();
    expect(await readVisualFile({ ...png, signal: controller.signal })).toMatchObject({ ok: false, error: "Reading that file took too long. Please try again.", kind: "timeout", providerCalled: true });
  });

  it("maps a provider failure without leaking details", async () => {
    configure(); stubFetch(() => new Response("{}", { status: 429 }));
    expect(await readVisualFile({ ...png, signal: new AbortController().signal })).toMatchObject({ ok: false, error: "The provider rate limit was reached. Try again later.", kind: "provider", providerCalled: true, usage: null });
  });

  it("keeps the streamed text when the model hits its output limit, marked truncated", async () => {
    configure(); stubFetch(() => sse(["# Title\n", "first part"], null, "length"));
    expect(await readVisualFile({ ...png, signal: new AbortController().signal })).toEqual({ ok: true, text: "# Title\nfirst part", truncated: true, providerCalled: true, usage: null });
  });

  it("still fails as blank when the output limit is hit with no text", async () => {
    configure(); stubFetch(() => sse([], null, "length"));
    expect(await readVisualFile({ ...png, signal: new AbortController().signal })).toMatchObject({ ok: false, kind: "blank", providerCalled: true });
  });

  it("classifies a stream failure as a provider failure", async () => {
    configure(); stubFetch(() => sse(["x"], null, "content_filter"));
    expect(await readVisualFile({ ...png, signal: new AbortController().signal })).toMatchObject({ ok: false, kind: "provider", providerCalled: true });
  });

  it("does not call fetch when OpenAI is not configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", ""); vi.stubEnv("SUMOPOD_API_KEY", ""); vi.stubEnv("AI_API_KEY", "");
    const { fetchMock } = stubFetch(() => sse(["x"]));
    expect(await readVisualFile({ ...png, signal: new AbortController().signal })).toEqual({ ok: false, error: "Reading images isn't available right now.", kind: "not_configured", usage: null, providerCalled: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
