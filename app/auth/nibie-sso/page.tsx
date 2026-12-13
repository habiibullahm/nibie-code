"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Brand } from "@/components/brand";

export default function NibieSsoPage() {
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const rawHash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    window.history.replaceState(null, "", window.location.pathname);
    const ticket = new URLSearchParams(rawHash).get("ticket");

    if (!ticket) {
      queueMicrotask(() => {
        setError("Missing sign-in ticket. Please continue from NibieRouter or sign in directly.");
      });
      return;
    }

    fetch("/api/auth/nibie-sso/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as { ok?: boolean; next?: string; error?: { message?: string } } | null;
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error?.message ?? "Single sign-on ticket could not be verified.");
        }
        window.location.replace(typeof data.next === "string" && data.next.startsWith("/") ? data.next : "/chat");
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Single sign-on failed.");
      });
  }, []);

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Brand href="/" label="Nibie Chat" />
        <h1 className="auth-title">{error ? "Sign-in paused" : "Signing you in"}</h1>
        <p className="auth-subtitle">
          {error ? "Could not finish the NibieRouter session handoff." : "Verifying your NibieRouter session."}
        </p>
        {error ? (
          <>
            <p role="alert" className="auth-error">{error}</p>
            <Link href="/login" className="auth-submit" style={{ display: "block", textAlign: "center", textDecoration: "none" }}>
              Go to sign in
            </Link>
          </>
        ) : null}
      </section>
    </main>
  );
}
