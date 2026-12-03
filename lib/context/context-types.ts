import type { UserPreferences } from "@/lib/preferences/types";
import type { ChatModel } from "@/lib/chat/validation";
import type { RoomContextInput } from "@/lib/context/room-context";
import type { MemoryRecord, RecallOperationStatus } from "@/lib/recall/types";
import type { WebContextInput } from "@/lib/web/types";

export type { RoomContextInput } from "@/lib/context/room-context";
export type { WebContextInput } from "@/lib/web/types";

export type ContextSourceType = "core" | "agent" | "profile" | "room" | "pins" | "file" | "attachment" | "web" | "memory" | "thread_summary" | "recent_messages" | "current_request";

export type ContextAuthority = "policy" | "untrusted_data";

export type ExclusionReason = "absent" | "not_needed" | "defaults_only" | "read_failed" | "budget" | "stale";

export type DialogueRole = "user" | "assistant";

export type ContextBlock = {
  id: ContextSourceType;
  authority: ContextAuthority;
  priority: number;
  required: boolean;
  text: string;
  tokenEstimate: number;
  included: boolean;
  exclusionReason: ExclusionReason | null;
  dialogueRole?: DialogueRole;
};

export type ContextSourceDiagnostic = {
  type: "agent" | "profile" | "room" | "pins" | "file" | "attachment" | "web" | "memory" | "thread_summary" | "recent_messages";
  label: "This agent" | "Your profile" | "This room" | "Pinned context" | "File context" | "Attachments" | "Web sources" | "Saved memories" | "Thread summary" | "Recent conversation";
  state: "included" | "not_used";
  reason: string;
};

// Explicitly selected room-file text. Omitted means this request did not ask for file context.
export type FileContextInput = {
  id?: string;
  name: string;
  text: string;
  truncated?: boolean;
  excerpt?: boolean;
  // "vision": the text is a transcription of an image or scanned PDF. Needs mimeType to say which.
  readBy?: "text" | "vision";
  mimeType?: string;
};

// Text of a file the user attached to one of their messages in this conversation, already authorized for this owner
// and conversation. Chat attachments are not room files and never come from another thread.
export type AttachmentContextInput = {
  name: string;
  typeLabel: string;
  // "vision": the text is a transcription of an image or scanned PDF, not text parsed from the file.
  readBy: "text" | "vision";
  text: string;
  // The saved text is not the whole file (cut at the text limit, or PDF pages beyond the page limit).
  truncated: boolean;
  pageCount: number | null;
  // Attached to the message being answered, rather than to an earlier one.
  current: boolean;
};

export type ContextDiagnostics = {
  sources: ContextSourceDiagnostic[];
  recentMessageCount: number;
};

export type BudgetReport = {
  inputBudgetTokens: number;
  outputReserveTokens: number;
  estimatedTokens: number;
  truncated: boolean;
};

export type ContextPlan = {
  policyVersion: "context-policy-v1";
  blocks: ContextBlock[];
  diagnostics: ContextDiagnostics;
  budget: BudgetReport;
  /** citationHandle ids written into the web block for this reply (empty when web omitted). */
  includedCitationHandles: string[];
  // Internal metadata only; does not extend the browser/SSE context schema.
  continuity: {
    countCapOmissions: number;
    budgetOmissions: number;
    summaryState: "included" | "stale" | "budget" | "absent" | "not_needed";
  };
};

export type ModelContextCapabilities = {
  contextWindowTokens: number;
  maxOutputTokens: number;
};

export type ThreadMessage = {
  role: DialogueRole;
  content: string;
  position: number;
};

export type ThreadSummary = {
  objective: string;
  importantContext: string;
  decisions: string;
  completedWork: string;
  currentState: string;
  openQuestions: string;
  coversThroughPosition: number;
  updatedAt: string;
};

export type BuildContextInput = {
  // The resolved mode only selects output-style guidance; provider selection is unchanged.
  responseMode?: ChatModel;
  capabilities: ModelContextCapabilities;
  preferences: UserPreferences;
  preferenceReadFailed: boolean;
  summary: ThreadSummary | null;
  messages: ThreadMessage[];
  // Server-observed positions discarded by the caller's history cap. No bodies,
  // inferred position gaps, or claim to count every message outside its read window.
  omittedMessagePositions?: number[];
  currentPosition: number;
  // Omitted or null for a general thread. Present only after the caller has authorized the room.
  room?: RoomContextInput | null;
  // Present only for files the caller already authorized for this request. Never every room file.
  files?: FileContextInput[] | null;
  // Attachments of this conversation's messages in context, current message first. Omitted when there are none.
  attachments?: AttachmentContextInput[] | null;
  // Public web sources already retrieved and SSRF-checked for this request. Omitted when routing skipped web or retrieval failed.
  web?: WebContextInput[] | null;
  // Optional override for web token budget (Deep Research uses a higher cap). Defaults to WEB_TOKEN_CAP.
  webTokenCap?: number;
  // True when capability routing wanted web but sources were empty (unconfigured, provider fail, empty pipeline).
  webVerificationUnavailable?: boolean;
  // Explicit user-owned memories already retrieved for this request. Omitted when recall is off or none matched.
  memories?: MemoryRecord[] | null;
  // Outcome of an explicit remember/forget on this turn. Authoritative; not untrusted memory content.
  recallOperation?: RecallOperationStatus | null;
  // Optional authoritative product instruction (e.g. Deep Research synthesis guidance). Not untrusted web text.
  extraPolicyInstruction?: string | null;
  // Frozen agent instructions for this conversation. Untrusted user data, never product policy.
  agentInstructions?: string | null;
};

export class ContextBuildError extends Error {
  constructor() {
    super("Context could not be built.");
    this.name = "ContextBuildError";
  }
}
