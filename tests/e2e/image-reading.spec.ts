import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fulfillAgentsList, rscActionBody } from "./chat-core-actions";

const conversation = "5e9bdcca-9205-4fea-a773-13952bb78c44";
const roomId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const transcription = "Receipt from Harbor Cafe. Total: 42.50.";
const receipt = { name: "receipt.png", mimeType: "image/png", buffer: readFileSync("tests/fixtures/attachments/receipt.png") };

// No live model: the finalize, reading and Room file endpoints are stubbed at the network layer.
test("a chat image is read, shown as Image, and its transcription is viewable", async ({ page }: { page: Page }) => {
  const attachmentId = crypto.randomUUID();
  await page.route("**/storage.example/**", async (route) => {
    const method = route.request().method();
    const headers = { "Tus-Resumable": "1.0.0", "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Upload-Offset,Location,Tus-Resumable" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "POST,HEAD,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "authorization,x-signature,tus-resumable,upload-length,upload-metadata,upload-offset,content-type" } });
    const length = Number(route.request().headers()["upload-length"] || receipt.buffer.byteLength);
    if (method === "POST") return route.fulfill({ status: 201, headers: { ...headers, Location: `https://storage.example/storage/v1/upload/resumable/sign/uploads/${crypto.randomUUID()}`, "Upload-Offset": String(length) }, body: "" });
    return route.fulfill({ status: 204, headers: { ...headers, "Upload-Offset": String(length) }, body: "" });
  });
  await page.route("**/api/chat/attachments/upload-init", async (route) => {
    const uploadId = crypto.randomUUID();
    await route.fulfill({ status: 201, json: { upload: { uploadId, path: `user/drafts/${uploadId}/${uploadId}.png`, token: "tok", bucket: "chat-attachment-staging", tusEndpoint: "https://storage.example/storage/v1/upload/resumable/sign", contentType: "image/png" } } });
  });
  await page.route("**/api/chat/attachments/finalize", async (route) => {
    await route.fulfill({ status: 201, json: { attachment: { id: attachmentId, name: "receipt.png", mimeType: "image/png", sizeBytes: receipt.buffer.byteLength, truncated: false, pageCount: null, readBy: "vision" } } });
  });
  await page.route(`**/api/chat/attachments/${attachmentId}/reading`, (route) => route.fulfill({ json: { text: transcription, truncated: false } }));
  await page.route("**/preview/chat-core**", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const args = JSON.parse(route.request().postData() ?? "[]") as unknown[];
    if (await fulfillAgentsList(route, args)) return;
    await route.fulfill({ contentType: "text/x-component", body: rscActionBody({ data: [] }) });
  });
  await page.goto("/preview/chat-core?workspace=1&mode=Balanced&conversation=" + conversation);

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Attach file", exact: true }).click();
  await (await chooser).setFiles([receipt]);

  const chip = page.locator(".attachment-chip.is-ready");
  await expect(chip).toContainText("receipt.png");
  await expect(chip).toContainText("Image");
  await chip.getByRole("button", { name: "What Nibie read" }).click();
  const dialog = page.getByRole("dialog", { name: "What Nibie read" });
  await expect(dialog).toContainText(transcription);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("the same image added as a Room file is listed as Image", async ({ page }: { page: Page }) => {
  const fileId = crypto.randomUUID();
  const saved = { id: fileId, original_name: "receipt.png", mime_type: "image/png", size_bytes: receipt.buffer.byteLength, created_at: "2026-12-04T00:00:00.000Z", read_by: "vision" };
  await page.route("**/preview/room-files", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ contentType: "text/x-component", body: rscActionBody({ data: [] }) });
  });
  await page.route(`**/api/rooms/${roomId}/files`, (route) => route.fulfill({ status: 201, json: { file: saved } }));
  await page.route(`**/api/rooms/${roomId}/files/${fileId}/reading`, (route) => route.fulfill({ json: { text: transcription, truncated: false } }));
  await page.goto("/preview/room-files");

  await expect(page.getByText("Reading an image or scanned PDF uses 3 credits.")).toBeVisible();
  await expect(page.getByText("No files in this room yet.")).toBeVisible();
  await page.getByLabel("Choose a file").setInputFiles(receipt);
  const row = page.locator(".room-file");
  await expect(row).toContainText("receipt.png");
  await expect(row).toContainText("Image ·");
  await row.getByRole("button", { name: "What Nibie read" }).click();
  await expect(page.getByRole("dialog", { name: "What Nibie read" })).toContainText(transcription);
});
