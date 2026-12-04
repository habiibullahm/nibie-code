import { ATTACHMENT_TYPES, MAX_ATTACHMENTS_PER_MESSAGE, MAX_ATTACHMENTS_TOTAL_BYTES } from "@/lib/attachments/limits";
import { attachmentErrors, checkAttachmentFile } from "@/lib/attachments/rules";

export type PlannedDraft = {
  key: string;
  name: string;
  sizeBytes: number;
  typeLabel: string;
  status: "uploading" | "error";
  error?: string;
  retryable: false;
  file?: File;
};

// Which of the picked files join the draft. `existing` must already include every earlier accepted file, or the limits can be bypassed.
export function planAttachmentAdd(existing: { status: string; sizeBytes: number }[], files: File[]): { accepted: PlannedDraft[]; refused: string } {
  const kept = existing.filter((item) => item.status !== "error");
  let count = kept.length;
  let total = kept.reduce((sum, item) => sum + item.sizeBytes, 0);
  let refused = "";
  const accepted: PlannedDraft[] = [];
  for (const file of files) {
    const key = crypto.randomUUID();
    const checked = checkAttachmentFile(file);
    if ("error" in checked) {
      accepted.push({ key, name: file.name || "File", sizeBytes: file.size, typeLabel: "File", status: "error", error: checked.error, retryable: false });
      continue;
    }
    if (count >= MAX_ATTACHMENTS_PER_MESSAGE) { refused = attachmentErrors.tooMany; continue; }
    if (total + file.size > MAX_ATTACHMENTS_TOTAL_BYTES) { refused = attachmentErrors.totalTooLarge; continue; }
    count += 1;
    total += file.size;
    accepted.push({ key, name: checked.name, sizeBytes: file.size, typeLabel: ATTACHMENT_TYPES[checked.extension].label, status: "uploading", retryable: false, file });
  }
  return { accepted, refused };
}

// An async add captures the generation when it starts and drops its result if reset or unmount bumped it meanwhile.
export function createAddGuard() {
  let generation = 0;
  return {
    invalidate: () => { generation += 1; },
    begin: () => { const started = generation; return () => started === generation; },
  };
}
