import { describe, expect, it, vi } from "vitest";

const createSupabaseServerClient = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));

import { createWorkbenchDocumentAction } from "@/app/actions/workbench";
import { GET as readDocument } from "@/app/api/workbench/documents/[id]/route";
import { GET as exportDocument } from "@/app/api/workbench/documents/[id]/export/route";
import { GET as listVersions } from "@/app/api/workbench/documents/[id]/versions/route";
import { POST as revise } from "@/app/api/workbench/revise/route";

describe("Workbench while its UI is off", () => {
  it("answers 404 on every route and saves nothing through actions", async () => {
    const context = { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) };
    const request = () => new Request("https://chat.nibie.app/api/workbench", { method: "GET" });
    for (const response of [
      await readDocument(request(), context),
      await exportDocument(request(), context),
      await listVersions(request(), context),
      await revise(new Request("https://chat.nibie.app/api/workbench/revise", { method: "POST", body: "{}" })),
    ]) expect(response.status).toBe(404);
    expect(await createWorkbenchDocumentAction({ title: "T", content: "C" })).toMatchObject({ error: expect.any(String) });
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
  });
});
