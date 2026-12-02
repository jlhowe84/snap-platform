import { createClient } from "@/lib/supabase/server";
import { fetchOriginalHtml } from "@/lib/support/attachments";

// One support email as its sender designed it. The person's own session reads
// the message row, so the database decides who may open it. The HTML comes
// from outside, so the page is served locked down: the browser treats it as a
// stranger to this site (sandbox), runs no script, loads no font, frame or
// form, and loads pictures only when the person asks for them (?pictures=1),
// because loading a picture tells the sender the email was opened.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = (text: string, status: number) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: Request, ctx: RouteContext<"/support/original/[messageId]">) {
  const { messageId } = await ctx.params;
  if (!UUID.test(messageId)) return plain("Not found", 404);
  const pictures = new URL(req.url).searchParams.get("pictures") === "1";

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("support_messages")
    .select("company_id, gmail_message_id, direction, support_conversations(mailbox)")
    .eq("id", messageId)
    .maybeSingle();
  const mailbox = (row?.support_conversations as { mailbox: string } | null)?.mailbox;
  if (!row || !row.gmail_message_id || row.direction === "note" || !mailbox) return plain("Not found", 404);

  let html: string | null;
  try {
    html = await fetchOriginalHtml({ companyId: row.company_id, mailbox, gmailMessageId: row.gmail_message_id });
  } catch {
    return plain("The email could not be read from the mailbox. Try again in a moment.", 502);
  }
  if (!html) return plain("This email has no designed version. The text on the conversation page is all of it.", 404);

  const bar =
    `<div style="all:initial;display:block;font:14px Arial,Helvetica,sans-serif;background:#1c1c1c;color:#fff;padding:10px 16px">` +
    (pictures
      ? "Pictures are showing. The sender may be able to tell this email was opened."
      : `Pictures are blocked. <a href="?pictures=1" target="_self" style="color:#ffb27a">Show pictures</a>`) +
    `</div><base target="_blank">`;
  return new Response(bar + html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "private, no-store",
      "content-security-policy":
        `sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; style-src 'unsafe-inline'; ` +
        `img-src ${pictures ? "https: data:" : "data:"}; form-action 'none'; base-uri 'none'`,
    },
  });
}
