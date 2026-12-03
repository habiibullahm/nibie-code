import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/get-user";
import { getProductName } from "@/lib/config/branding";
import { hasSupabasePublicConfig } from "@/lib/config/supabase";
import { chatPath } from "@/lib/routes";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AuthForm } from "@/components/auth-form";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  if (hasSupabasePublicConfig()) {
    const supabase = await createSupabaseServerClient();
    if (await getAuthenticatedUser(supabase)) {
      redirect(chatPath);
    }
  }
  return <AuthForm mode="sign-up" productName={getProductName()} />;
}
