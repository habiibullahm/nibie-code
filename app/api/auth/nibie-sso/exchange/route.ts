import { NextResponse } from "next/server";
import { exchangeChatSsoTicket } from "@/lib/auth/nibie-sso";
import { hasSupabasePublicConfig } from "@/lib/config/supabase";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { ticket?: unknown } = {};
  try {
    body = (await request.json()) as { ticket?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "invalid_request", message: "Invalid JSON body" } },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const enabled = process.env.NIBIE_SSO_ENABLED === "true";
  const secret = process.env.NIBIE_SSO_SECRET;
  const adminClient = createServiceRoleClient();
  const serverClient = hasSupabasePublicConfig() ? await createSupabaseServerClient() : null;

  const result = await exchangeChatSsoTicket({
    ticket: body.ticket,
    enabled,
    secret,
    adminClient,
    serverClient,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: { code: result.code, message: result.message } },
      { status: result.status, headers: { "cache-control": "no-store" } },
    );
  }

  return NextResponse.json(
    { ok: true, next: result.next },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}
