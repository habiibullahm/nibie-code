import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth/get-user";
import { validateConversationId } from "@/lib/chat/validation";
import { saveRoomFile, type RoomFileClient } from "@/lib/files/service";
import { MAX_FILE_BYTES } from "@/lib/files/limits";
import { readRoomFileForm } from "@/lib/files/request";
import { requestIdFrom } from "@/lib/observability/request-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const forbiddenFields = ["user_id", "userId", "storage_path", "storagePath", "extracted_text", "extractedText"];

export async function POST(request: Request, context: { params: Promise<{ roomId: string }> }) {
  try {
    const supabase = await createSupabaseServerClient();
    const user = await getAuthenticatedUser(supabase);
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    const origin = request.headers.get("origin");
    const url = new URL(request.url);
    if (origin && origin !== url.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    if ([...url.searchParams.keys()].some((name) => forbiddenFields.includes(name))) {
      return NextResponse.json({ error: "File access uses your session." }, { status: 400 });
    }
    const { roomId } = await context.params;
    const parsedRoom = validateConversationId(roomId);
    if (!parsedRoom.success) return NextResponse.json({ error: "Choose a valid room." }, { status: 400 });

    const formResult = await readRoomFileForm(request, MAX_FILE_BYTES + 64 * 1024);
    if ("tooLarge" in formResult) return NextResponse.json({ error: "That upload request is larger than the allowed limit." }, { status: 413 });
    if ("invalid" in formResult) return NextResponse.json({ error: "Choose a file to add." }, { status: 400 });
    const form = formResult.form;
    if (forbiddenFields.some((name) => form.has(name))) return NextResponse.json({ error: "File access uses your session." }, { status: 400 });
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to add." }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "That file is larger than 5 MB." }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await saveRoomFile(supabase as unknown as RoomFileClient, user.id, parsedRoom.data, {
      filename: file.name,
      mimeType: file.type,
      bytes,
    }, { supabase: supabase as unknown as SupabaseClient, requestId: requestIdFrom(request), signal: request.signal });
    if (saved.error || !saved.data) {
      const status = saved.status ?? (saved.error === "That room is no longer available." ? 404 : saved.error === "This room already has 20 files." || saved.error?.startsWith("That file") || saved.error?.startsWith("That PDF") || saved.error?.startsWith("That DOCX") || saved.error?.startsWith("That image") || saved.error?.startsWith("That scan") || saved.error?.startsWith("Use a") || saved.error?.startsWith("Choose a") ? 400 : 503);
      return NextResponse.json({ error: saved.error ?? "We couldn't save that file. Please try again." }, { status });
    }
    return NextResponse.json({ file: saved.data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "We couldn't save that file. Please try again." }, { status: 503 });
  }
}
