// Formatted mail a person writes in the reply box: bold, italic, underline,
// lists and links. The browser hands over HTML; nothing from it is trusted.
// cleanHtml() rebuilds it from an allow-list, so the email carries only these
// tags, with no attributes except a link's http(s) or mailto address.
// richToText() is the plain version for the stored copy and for mail apps
// that do not show formatting.

const PLAIN: Record<string, string> = { b: "strong", strong: "strong", i: "em", em: "em", u: "u", ul: "ul", ol: "ol", li: "li", p: "p", div: "div", br: "br" };
const DROP_WHOLE = /<(script|style|head|title|iframe|object|embed|svg|math|template|noscript)\b[\s\S]*?(<\/\1\s*>|$)/gi;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const escapeText = (s: string) => s.replace(/&(?!(?:[a-z]+|#\d+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function decode(s: string) {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

/** A link address a customer may be sent: http, https or mailto only. */
export function linkHref(raw: string): string | null {
  const value = decode(raw).trim();
  if (/^mailto:[^\s<>"]+@[^\s<>"]+$/i.test(value)) return value;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The HTML rebuilt from the allow-list. Unknown tags vanish; their words stay. */
export function cleanHtml(html: string): string {
  const source = html.replace(/<!--[\s\S]*?-->/g, "").replace(DROP_WHOLE, "");
  const open: string[] = [];
  let out = "";
  let last = 0;
  const tag = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    out += escapeText(source.slice(last, m.index));
    last = m.index + m[0].length;
    const closing = m[0].startsWith("</");
    const name = m[1].toLowerCase();
    if (name === "a") {
      if (closing) {
        if (open.includes("a")) {
          while (open.length) {
            const t = open.pop()!;
            out += `</${t}>`;
            if (t === "a") break;
          }
        }
        continue;
      }
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(m[2]);
      const safe = href ? linkHref(href[1] ?? href[2] ?? href[3] ?? "") : null;
      if (safe && !open.includes("a")) {
        out += `<a href="${escapeAttr(safe)}">`;
        open.push("a");
      }
      continue;
    }
    const mapped = PLAIN[name];
    if (!mapped) continue;
    if (mapped === "br") {
      if (!closing) out += "<br>";
      continue;
    }
    if (!closing) {
      out += `<${mapped}>`;
      open.push(mapped);
    } else if (open.includes(mapped)) {
      while (open.length) {
        const t = open.pop()!;
        out += `</${t}>`;
        if (t === mapped) break;
      }
    }
  }
  out += escapeText(source.slice(last));
  while (open.length) out += `</${open.pop()}>`;
  return out.trim();
}

/** True when the cleaned HTML has formatting a plain email could not carry. */
export function hasFormatting(clean: string): boolean {
  return /<(strong|em|u|ul|ol|a)\b/.test(clean);
}

/** The plain version of cleaned HTML: lists as lines, a link as "words (address)". */
export function richToText(clean: string): string {
  let n = 0;
  let ordered = false;
  const text = clean
    // One pass, so each item is numbered by the list it sits in.
    .replace(/<(\/?)(ul|ol|li)>/g, (_, closing: string, t: string) => {
      if (t === "li") return closing ? "" : ordered ? `\n${++n}. ` : "\n- ";
      if (!closing) {
        ordered = t === "ol";
        n = 0;
      }
      return "\n";
    })
    .replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, (_, href: string, words: string) => {
      const label = words.replace(/<[^>]+>/g, "").trim();
      const address = decode(href).replace(/^mailto:/i, "");
      return !label || label === address || decode(label) === address ? address : `${label} (${address})`;
    })
    .replace(/<br>/g, "\n")
    .replace(/<\/(p|div)>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decode(text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The HTML part of the email: the cleaned body in a plain, readable wrapper. */
export function emailHtml(clean: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1a1a">${clean}</div>`;
}

/** A line for a staff note naming the files that went with a test email. */
export function attachedNote(files: { filename: string }[]): string {
  return files.length ? `\n\nAttached: ${files.map((f) => f.filename).join(", ")}` : "";
}
