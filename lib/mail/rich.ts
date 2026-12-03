// Formatted mail a person writes in the reply box: bold, italic, underline,
// lists, links, text size, text color and simple tables. The browser hands
// over HTML; nothing from it is trusted. cleanHtml() rebuilds it from an
// allow-list, so the email carries only these tags. The only attributes are a
// link's http(s) or mailto address, a size or color written here from a
// checked value, and the fixed look of a table.
// richToText() is the plain version for the stored copy and for mail apps
// that do not show formatting.

const PLAIN: Record<string, string> = { b: "strong", strong: "strong", i: "em", em: "em", u: "u", ul: "ul", ol: "ol", li: "li", p: "p", div: "div", br: "br" };
// Table tags, each with the one look it is given.
const CELL = "border:1px solid #999999;padding:4px 8px;vertical-align:top;text-align:left";
const TABLE: Record<string, string> = { table: "border-collapse:collapse", thead: "", tbody: "", tr: "", td: CELL, th: `${CELL};font-weight:bold` };

/** The text sizes the editor offers, in pixels. 14 is the normal size and needs no mark. */
export const TEXT_SIZES = [12, 14, 18, 24] as const;
// What browsers write for a size: <font size="1..7"> or a CSS keyword.
const FONT_SIZE: Record<string, number> = { "1": 12, "2": 12, "3": 14, "4": 18, "5": 18, "6": 24, "7": 24 };
const SIZE_WORD: Record<string, number> = { "x-small": 12, small: 12, medium: 14, large: 18, "x-large": 24, "xx-large": 24 };

/** A color as #rrggbb, from #rgb, #rrggbb or rgb(r, g, b). Null for anything else. */
export function textColor(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(v);
  if (!m) return null;
  const parts = [m[1], m[2], m[3]].map(Number);
  return parts.every((n) => n <= 255) ? `#${parts.map((n) => n.toString(16).padStart(2, "0")).join("")}` : null;
}

const attr = (attrs: string, name: string) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
};

/** The size and color a <font> or <span> asks for, as a style built only from checked values. */
function spanStyle(attrs: string): string {
  const style = decode(attr(attrs, "style") ?? "");
  const css = (prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "i").exec(style)?.[1]?.trim() ?? "";
  const color = textColor(decode(attr(attrs, "color") ?? "")) ?? textColor(css("color"));
  const asked = css("font-size").toLowerCase();
  const px = /^(\d{1,2})px$/.exec(asked);
  const size = FONT_SIZE[attr(attrs, "size") ?? ""] ?? SIZE_WORD[asked] ?? (px ? Number(px[1]) : undefined);
  const out: string[] = [];
  if (color) out.push(`color:${color}`);
  if (size && size !== 14 && (TEXT_SIZES as readonly number[]).includes(size)) out.push(`font-size:${size}px`);
  return out.join(";");
}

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
  // Each <font> or <span> met, and whether it was kept, so its closing tag closes the right thing.
  const spans: boolean[] = [];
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
    if (name === "font" || name === "span") {
      if (!closing) {
        const style = spanStyle(m[2]);
        spans.push(!!style);
        if (style) {
          out += `<span style="${escapeAttr(style)}">`;
          open.push("span");
        }
      } else if (spans.pop() && open.includes("span")) {
        while (open.length) {
          const t = open.pop()!;
          out += `</${t}>`;
          if (t === "span") break;
        }
      }
      continue;
    }
    if (name in TABLE) {
      if (!closing) {
        out += TABLE[name] ? `<${name} style="${TABLE[name]}">` : `<${name}>`;
        open.push(name);
      } else if (open.includes(name)) {
        while (open.length) {
          const t = open.pop()!;
          out += `</${t}>`;
          if (t === name) break;
        }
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
  return /<(strong|em|u|ul|ol|a|span|table)\b/.test(clean);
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
    // A table row becomes one line, its cells set apart.
    // A line break that only holds an empty cell open is not a line.
    .replace(/(?:<br>)+((?:<\/span>)*<\/t[dh]>)/g, "$1")
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/g, " | ")
    .replace(/<\/tr>/g, "\n")
    .replace(/<\/table>/g, "\n")
    .replace(/<br>/g, "\n")
    .replace(/<\/(p|div)>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decode(text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The HTML part of the email: the cleaned body in a plain, readable wrapper. */
export function emailHtml(clean: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1a1a">${clean}</div>`;
}

/**
 * Plain words as HTML: the same lines, with web addresses made into links.
 * Mail that goes out as plain text only is cut into short lines by Gmail on
 * the way out, so every email also carries this version, which mail apps
 * wrap to the width of the window.
 */
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const url = /https?:\/\/[^\s<>"]+/g;
  let out = "";
  let last = 0;
  for (let m = url.exec(text); m; m = url.exec(text)) {
    // A full stop or bracket that ends the sentence is not part of the address.
    const address = m[0].replace(/[.,;:!?)\]'"]+$/, "");
    const safe = linkHref(address);
    out += esc(text.slice(last, m.index));
    out += safe ? `<a href="${escapeAttr(safe)}">${esc(address)}</a>` : esc(address);
    last = m.index + address.length;
    url.lastIndex = last;
  }
  out += esc(text.slice(last));
  return out.replace(/\r?\n/g, "<br>\r\n");
}

/** A line for a staff note naming the files that went with a test email. */
export function attachedNote(files: { filename: string }[]): string {
  return files.length ? `\n\nAttached: ${files.map((f) => f.filename).join(", ")}` : "";
}
