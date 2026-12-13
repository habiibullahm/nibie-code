import { describe, expect, it, vi } from "vitest";
import {
  exchangeChatSsoTicket,
  InMemoryReplayGuard,
  NIBIE_SSO_CHAT_AUDIENCE,
  NIBIE_SSO_ISSUER,
  sanitizeChatNext,
  signNibieSsoTicket,
  verifyNibieSsoTicket,
} from "../../lib/auth/nibie-sso";

const SECRET = "chat-unit-test-shared-secret-32c";

describe("nibie-code SSO ticket exchange", () => {
  it("sanitizes relative next paths and defaults bare slash to /chat", () => {
    expect(sanitizeChatNext("/")).toBe("/chat");
    expect(sanitizeChatNext("/?utm_source=router_dashboard")).toBe("/chat?utm_source=router_dashboard");
    expect(sanitizeChatNext("/chat?room=abc")).toBe("/chat?room=abc");
    expect(sanitizeChatNext("https://evil.com")).toBe("/chat");
    expect(sanitizeChatNext("//evil.com")).toBe("/chat");
    expect(sanitizeChatNext("/ok\r\n")).toBe("/chat");
  });

  it("verifies valid tickets and rejects expired, tampered, or wrong-audience tickets", async () => {
    const now = 1765630000;
    const token = await signNibieSsoTicket(
      {
        iss: NIBIE_SSO_ISSUER,
        aud: NIBIE_SSO_CHAT_AUDIENCE,
        sub: "router-user-1",
        email: "user@example.com",
        name: "Test User",
        next: "/chat",
        jti: "jti-1",
        iat: now,
        exp: now + 60,
      },
      SECRET,
    );

    const claims = await verifyNibieSsoTicket(token, SECRET, NIBIE_SSO_CHAT_AUDIENCE, now + 10);
    expect(claims?.sub).toBe("router-user-1");
    expect(await verifyNibieSsoTicket(token, SECRET, NIBIE_SSO_CHAT_AUDIENCE, now + 60)).toBeNull();
    expect(await verifyNibieSsoTicket(token, SECRET, "cloud.nibie.app", now + 10)).toBeNull();
    expect(await verifyNibieSsoTicket(`${token}x`, SECRET, NIBIE_SSO_CHAT_AUDIENCE, now + 10)).toBeNull();
  });

  it("exchanges ticket once into Supabase SSR session and blocks jti replay", async () => {
    const now = 1765630000;
    const token = await signNibieSsoTicket(
      {
        iss: NIBIE_SSO_ISSUER,
        aud: NIBIE_SSO_CHAT_AUDIENCE,
        sub: "router-99",
        email: "alice@example.com",
        name: "Alice",
        next: "/?utm_source=router_dashboard",
        jti: "unique-jti-1",
        iat: now,
        exp: now + 60,
      },
      SECRET,
    );

    const createUser = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn().mockResolvedValue({
      data: {
        user: { id: "sb-user-1", app_metadata: {} },
        properties: { hashed_token: "hash-tok-1" },
      },
      error: null,
    });
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const verifyOtp = vi.fn().mockResolvedValue({ error: null });
    const replayGuard = new InMemoryReplayGuard();

    const ok = await exchangeChatSsoTicket({
      ticket: token,
      enabled: true,
      secret: SECRET,
      adminClient: { auth: { admin: { createUser, generateLink, updateUserById } } },
      serverClient: { auth: { verifyOtp } },
      replayGuard,
      nowSec: now + 5,
    });

    expect(ok).toEqual({ ok: true, status: 200, next: "/chat?utm_source=router_dashboard" });
    expect(createUser).toHaveBeenCalledOnce();
    expect(updateUserById).toHaveBeenCalledWith("sb-user-1", { app_metadata: { router_user_id: "router-99" } });
    expect(verifyOtp).toHaveBeenCalledWith({ type: "magiclink", token_hash: "hash-tok-1" });

    const replay = await exchangeChatSsoTicket({
      ticket: token,
      enabled: true,
      secret: SECRET,
      adminClient: { auth: { admin: { createUser, generateLink, updateUserById } } },
      serverClient: { auth: { verifyOtp } },
      replayGuard,
      nowSec: now + 6,
    });
    expect(replay).toMatchObject({ ok: false, status: 409, code: "replay_detected" });
  });

  it("returns 503 when disabled and 401 on invalid tickets", async () => {
    const adminClient = {
      auth: {
        admin: {
          createUser: vi.fn(),
          generateLink: vi.fn(),
          updateUserById: vi.fn(),
        },
      },
    };
    const serverClient = { auth: { verifyOtp: vi.fn() } };

    const disabled = await exchangeChatSsoTicket({
      ticket: "abc.def.ghi",
      enabled: false,
      secret: SECRET,
      adminClient,
      serverClient,
    });
    expect(disabled).toMatchObject({ ok: false, status: 503 });

    const invalid = await exchangeChatSsoTicket({
      ticket: "bad.jwt.token",
      enabled: true,
      secret: SECRET,
      adminClient,
      serverClient,
    });
    expect(invalid).toMatchObject({ ok: false, status: 401 });
  });
});
