// A small, safe reading of the Markdown a brief is written in: paragraphs,
// small headings, lists, bold, italics and links. It returns plain data, so
// nothing the model wrote reaches the page as HTML, and a link survives only
// when it is one of the links the brief's own facts carried.

import { isInternalPath } from "./facts";

export type BriefInline = { text: string; bold?: boolean; italic?: boolean; href?: string };
export type BriefBlock =
  | { kind: "h"; parts: BriefInline[] }
  | { kind: "p"; parts: BriefInline[] }
  | { kind: "list"; ordered: boolean; items: BriefInline[][] };

export function briefInline(text: string, allowed: ReadonlySet<string>): BriefInline[] {
  const out: BriefInline[] = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) {
      // Bold may wrap a link: **[Queue](/queue)**.
      for (const part of briefInline(m[1], allowed)) out.push({ ...part, bold: true });
    } else if (m[2] !== undefined) out.push({ text: m[2], italic: true });
    else {
      const label = m[3].replace(/\*\*/g, "");
      out.push(isInternalPath(m[4]) && allowed.has(m[4]) ? { text: label, href: m[4] } : { text: label });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function briefBlocks(body: string, allowed: ReadonlySet<string>): BriefBlock[] {
  const blocks: BriefBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: BriefInline[][] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", parts: briefInline(para.join(" "), allowed) });
    if (list) blocks.push({ kind: "list", ...list });
    para = [];
    list = null;
  };
  for (const rawLine of body.replace(/\r/g, "").split("\n")) {
    const line = rawLine.trim();
    if (!line) { flush(); continue; }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "h", parts: briefInline(heading[1].replace(/\*\*/g, ""), allowed) });
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d{1,2}[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = !bullet;
      if (para.length || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push(briefInline((bullet ?? numbered)![1], allowed));
      continue;
    }
    if (list) flush();
    para.push(line);
  }
  flush();
  return blocks;
}
