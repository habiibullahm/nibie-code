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
    expect(updateUserById).toHaveBeenCalledWith("sb-user-1", { app_metadata: { router_user_id: "router-99", router_sso: { jti: "unique-jti-1", iat: now } } });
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

  describe("account linking", () => {
    const now = 1765630000
    const claims = (over = {}) => ({
      iss: NIBIE_SSO_ISSUER, aud: NIBIE_SSO_CHAT_AUDIENCE, sub: "router-1", email: "eve@example.com", name: "", next: "/", jti: "jti-a", iat: now, exp: now + 60, ...over,
    })
    const setup = (user: Record<string, unknown>) => {
      const admin = {
        createUser: vi.fn().mockResolvedValue({ error: { message: "exists" } }),
        generateLink: vi.fn().mockResolvedValue({ data: { user: { id: "sb-1", ...user }, properties: { hashed_token: "h" } }, error: null }),
        updateUserById: vi.fn().mockResolvedValue({ error: null }),
      }
      const run = async (over = {}) =>
        exchangeChatSsoTicket({
          ticket: await signNibieSsoTicket(claims(over), SECRET),
          enabled: true,
          secret: SECRET,
          adminClient: { auth: { admin } },
          serverClient: { auth: { verifyOtp: vi.fn().mockResolvedValue({ error: null }) } },
          replayGuard: new InMemoryReplayGuard(), // a fresh isolate each time
          nowSec: now + 5,
        })
      return { admin, run }
    }

    it("refuses an account that belongs to another Router user", async () => {
      const { admin, run } = setup({ app_metadata: { router_user_id: "router-2" } })
      expect(await run()).toMatchObject({ ok: false, status: 409, code: "identity_mismatch" })
      expect(admin.updateUserById).not.toHaveBeenCalled()
    })

    it("refuses a used or older ticket on another isolate and accepts a newer one", async () => {
      const { run } = setup({ app_metadata: { router_user_id: "router-1", router_sso: { jti: "jti-a", iat: now } } })
      expect(await run()).toMatchObject({ ok: false, code: "replay_detected" })
      expect(await run({ jti: "jti-old", iat: now - 1, exp: now + 59 })).toMatchObject({ ok: false, code: "replay_detected" })
      // Two tickets from one second: after the second was used, the first must stay dead too.
      expect(await run({ jti: "jti-same-second", iat: now })).toMatchObject({ ok: false, code: "replay_detected" })
      expect(await run({ jti: "jti-b", iat: now + 1, exp: now + 61 })).toMatchObject({ ok: true })
    })

    it("replaces the password of an account that never confirmed its email", async () => {
      const squatted = setup({ email_confirmed_at: null, app_metadata: {} })
      expect(await squatted.run()).toMatchObject({ ok: true })
      expect(squatted.admin.updateUserById.mock.calls[0]![1]).toMatchObject({ password: expect.stringMatching(/^[0-9a-f-]{72}$/) })
      expect(squatted.admin.generateLink).toHaveBeenCalledTimes(2)

      const confirmed = setup({ email_confirmed_at: "2026-12-01T00:00:00Z", app_metadata: {} })
      await confirmed.run()
      expect(confirmed.admin.updateUserById.mock.calls[0]![1]).not.toHaveProperty("password")
    })

    it("does not sign in when the link to the Router account cannot be stored", async () => {
      const { admin, run } = setup({ app_metadata: {} })
      admin.updateUserById.mockResolvedValue({ error: { message: "down" } })
      expect(await run()).toMatchObject({ ok: false, status: 502 })
    })
  })
});
