import Link from "next/link";
import { briefBlocks, type BriefInline } from "@/lib/brief/blocks";

function Parts({ parts }: { parts: BriefInline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        let el: React.ReactNode = p.text;
        if (p.href) el = <Link href={p.href} className="font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">{p.text}</Link>;
        if (p.bold) el = <strong className="font-semibold">{el}</strong>;
        if (p.italic) el = <em>{el}</em>;
        return <span key={i}>{el}</span>;
      })}
    </>
  );
}

/**
 * A brief's words, read from its Markdown as plain data. Only the links the
 * brief's own facts carried become links; anything else stays as text.
 */
export function BriefText({ body, links }: { body: string; links: ReadonlySet<string> }) {
  return (
    <div className="max-w-[68ch] space-y-3 text-[0.95rem] leading-relaxed">
      {briefBlocks(body, links).map((b, i) => {
        if (b.kind === "h") return <h3 key={i} className="pt-2 font-display text-sm font-semibold uppercase tracking-wider text-muted"><Parts parts={b.parts} /></h3>;
        if (b.kind === "p") return <p key={i}><Parts parts={b.parts} /></p>;
        const List = b.ordered ? "ol" : "ul";
        return (
          <List key={i} className={b.ordered ? "list-decimal space-y-1.5 pl-5" : "list-disc space-y-1.5 pl-5 marker:text-accent"}>
            {b.items.map((item, k) => <li key={k}><Parts parts={item} /></li>)}
          </List>
        );
      })}
    </div>
  );
}
