import "server-only";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import type { NotionPage } from "./shape";

// Read-only Notion client, server side only. The key lives in Supabase Vault
// per company (integration "notion") and is read with the service role. The
// client can list a database's rows and read one page. It has no call that
// writes to Notion, and the integration behind the key is created with read
// access only.

const BASE_URL = "https://api.notion.com/v1";
const VERSION = "2022-06-28";
const REQUEST_TIMEOUT_MS = 15_000;
const ID = /^[0-9a-f]{32}$/;

const SecretSchema = z.object({ token: z.string().min(20) });

export async function loadNotionToken(companyId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("integration_secret", { p_company: companyId, p_integration: "notion" });
  if (error) throw new Error(`Could not read the Notion key: ${error.message}`);
  if (!data) return null;
  return SecretSchema.parse(JSON.parse(data)).token.trim();
}

const PageList = z.object({
  results: z.array(z.looseObject({ id: z.string() })),
  has_more: z.boolean().optional(),
  next_cursor: z.string().nullable().optional(),
});

type FetchLike = typeof fetch;

export function notionProblem(status: number): string {
  if (status === 401) return "Notion refused the key. Check the key stored for the platform.";
  if (status === 403 || status === 404) return "Notion did not share that database or page with the SNAP Platform connection.";
  if (status === 429) return "Notion asked the platform to slow down. The next run picks it up.";
  return `Notion answered with an error (${status}).`;
}

export function createNotionClient(token: string, fetchImpl: FetchLike = fetch) {
  async function call(method: "GET" | "POST", path: string, body?: unknown) {
    const res = await fetchImpl(`${BASE_URL}/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "notion-version": VERSION,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(notionProblem(res.status));
    return res.json() as Promise<unknown>;
  }

  return {
    /** Rows of a database whose Date is on or after a day, 100 at a time. */
    async rowsFrom(databaseId: string, fromDate: string, cursor?: string | null) {
      if (!ID.test(databaseId)) throw new Error("The Notion database id is not valid.");
      // A query only reads; Notion uses POST for it.
      const json = await call("POST", `databases/${databaseId}/query`, {
        page_size: 100,
        filter: { property: "Date", date: { on_or_after: fromDate } },
        sorts: [{ property: "Date", direction: "ascending" }],
        ...(cursor ? { start_cursor: cursor } : {}),
      });
      const page = PageList.parse(json);
      return { rows: page.results as NotionPage[], next: page.has_more ? (page.next_cursor ?? null) : null };
    },

    async page(pageId: string): Promise<NotionPage> {
      if (!ID.test(pageId)) throw new Error("The Notion page id is not valid.");
      return (await call("GET", `pages/${pageId}`)) as NotionPage;
    },
  };
}

export type NotionClient = ReturnType<typeof createNotionClient>;
