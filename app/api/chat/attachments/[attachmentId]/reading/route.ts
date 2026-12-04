import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth/get-user";
import { validateConversationId } from "@/lib/chat/validation";
import { attachmentErrors } from "@/lib/attachments/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

// Owner-only "What Nibie read": the stored transcription of an image or scanned PDF. The browser gets this text only here.
// Cookie session + RLS; no service role. Text-read, missing, and other owners' rows all answer the same 404.
export async function GET(_request: Request, context: { params: Promise<{ attachmentId: string }> }) {
  try {
    const supabase = await createSupabaseServerClient();
    const user = await getAuthenticatedUser(supabase);
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });

    const parsed = validateConversationId((await context.params).attachmentId);
    if (!parsed.success) return NextResponse.json({ error: "Choose a valid attachment." }, { status: 400, headers });

    const { data, error } = await supabase.from("message_attachments").select("extracted_text,truncated")
      .eq("id", parsed.data).eq("user_id", user.id).eq("read_by", "vision").maybeSingle();
    if (error) return NextResponse.json({ error: attachmentErrors.unavailable }, { status: 503, headers });
    if (!data) return NextResponse.json({ error: attachmentErrors.unavailable }, { status: 404, headers });
    return NextResponse.json({ text: String(data.extracted_text), truncated: Boolean(data.truncated) }, { headers });
  } catch {
    return NextResponse.json({ error: attachmentErrors.unavailable }, { status: 503, headers });
  }
}
