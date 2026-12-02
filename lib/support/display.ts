// How a stored email body is shown. The desk keeps only the text of each
// email, and marketing mail writes every link out in full: "Shop now
// (https://tracker.example/very/long...)". Here each such link is folded
// behind its words, and a bare address is shortened to its site. Nothing is
// fetched and nothing from the email is rendered as HTML.

export type BodyPiece = { text: string; href?: string };

const LINK = /https?:\/\/[^\s<>()"']+/;
// Words, then a link in round brackets: "Label (https://... )".
const LABELLED = /([^\n()]*?)[ \t]*\([ \t]*(https?:\/\/[^\s<>()"']+)[ \t]*\)/;
const IMAGE_NOTE = /\[(?:image|cid):[^\]\n]*\]/gi;

/** Only an http(s) address with a real host can become a link. */
export function safeHref(value: string): string | null {
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The site a link goes to, without "www.". */
export function linkSite(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "link";
  }
}

function bare(url: string): BodyPiece {
  // Trailing punctuation belongs to the sentence, not the address.
  const clean = url.replace(/[.,;:!?]+$/, "");
  const href = safeHref(clean);
  if (!href) return { text: url };
  return { text: clean.length > 60 ? `${linkSite(href)}/…` : clean, href };
}

/** The body as text and links, in order. */
export function bodyPieces(body: string): BodyPiece[] {
  const out: BodyPiece[] = [];
  const push = (p: BodyPiece) => {
    if (!p.text) return;
    const last = out[out.length - 1];
    if (last && !last.href && !p.href) last.text += p.text;
    else out.push(p);
  };
  let rest = body.replace(IMAGE_NOTE, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  while (rest) {
    const labelled = LABELLED.exec(rest);
    const plain = LINK.exec(rest);
    if (!plain) {
      push({ text: rest });
      break;
    }
    // Whichever comes first in the text; the labelled form holds its own address.
    if (labelled && labelled.index <= plain.index) {
      push({ text: rest.slice(0, labelled.index) });
      const href = safeHref(labelled[2]);
      const label = labelled[1].trim();
      if (href) push({ text: label || linkSite(href), href });
      else push({ text: labelled[0] });
      rest = rest.slice(labelled.index + labelled[0].length);
    } else {
      push({ text: rest.slice(0, plain.index) });
      const piece = bare(plain[0]);
      push(piece);
      // What the trim left behind (a full stop) stays as text.
      const used = piece.href ? plain[0].replace(/[.,;:!?]+$/, "").length : plain[0].length;
      rest = rest.slice(plain.index + used);
    }
  }
  return out;
}
