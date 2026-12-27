// Worker cron triggers are declared in wrangler.jsonc. Each cron expression here must also be listed there.
export const cronRoutes: Readonly<Record<string, string>> = {
  "15 3 * * *": "/api/cron/purge-temporary-chats",
  "*/15 * * * *": "/api/cron/reconcile-usage",
};

// Placeholder origin: the request goes straight to the in-Worker Next handler and never hits the network.
const internalOrigin = "https://chat.nibie.app";

export function cronRequest(cron: string, secret: string | undefined): Request {
  const path = cronRoutes[cron];
  if (!path) throw new Error(`No route mapped for cron "${cron}"`);
  if (!secret?.trim()) throw new Error("CRON_SECRET is not set");
  return new Request(`${internalOrigin}${path}`, { method: "POST", headers: { authorization: `Bearer ${secret.trim()}` } });
}
