import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth/get-user";
import { validateConversationId } from "@/lib/chat/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const missingFile = "That file is no longer available.";

// Owner-only "What Nibie read" for a Room file. Cookie session + RLS; scoped by room and file; vision rows only.
export async function GET(_request: Request, context: { params: Promise<{ roomId: string; fileId: string }> }) {
  try {
    const supabase = await createSupabaseServerClient();
    const user = await getAuthenticatedUser(supabase);
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });

    const params = await context.params;
    const room = validateConversationId(params.roomId);
    if (!room.success) return NextResponse.json({ error: "Choose a valid room." }, { status: 400, headers });
    const file = validateConversationId(params.fileId);
    if (!file.success) return NextResponse.json({ error: "Choose a valid file." }, { status: 400, headers });

    const { data, error } = await supabase.from("room_files").select("extracted_text,extracted_truncated")
      .eq("id", file.data).eq("room_id", room.data).eq("read_by", "vision").maybeSingle();
    if (error) return NextResponse.json({ error: missingFile }, { status: 503, headers });
    if (!data) return NextResponse.json({ error: missingFile }, { status: 404, headers });
    return NextResponse.json({ text: String(data.extracted_text), truncated: Boolean(data.extracted_truncated) }, { headers });
  } catch {
    return NextResponse.json({ error: missingFile }, { status: 503, headers });
  }
}
