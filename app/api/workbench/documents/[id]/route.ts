import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth/get-user";
import { WORKBENCH_UI_ENABLED } from "@/lib/workbench/flags";
import { getWorkbenchDocument } from "@/lib/workbench/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!WORKBENCH_UI_ENABLED) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const supabase = await createSupabaseServerClient();
  if (!await getAuthenticatedUser(supabase)) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const { id } = await context.params;
  const { document, error } = await getWorkbenchDocument(id);
  if (error) return NextResponse.json({ error }, { status: 503 });
  if (!document) return NextResponse.json({ error: "That document is no longer available." }, { status: 404 });
  return NextResponse.json({ document });
}
