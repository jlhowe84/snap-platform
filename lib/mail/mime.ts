import { emailHtml, textToHtml } from "./rich";

// Builds the plain-text message Gmail's send endpoint takes. Pure, so it can
// be tested without a mailbox.

export type PlainMail = {
  from: string;
  to: string[];
  subject: string;
  body: string;
  /**
   * A formatted version of the body, already cleaned (lib/mail/rich.ts).
   * Without one, the plain words are sent as HTML too, so no mail leaves as
   * plain text only: Gmail cuts plain-text mail into short lines.
   */
  html?: string | null;
  /** Shown beside the sender's address, like "John at SNAP Photo". */
  fromName?: string | null;
  /** The Message-ID this answers, so the reply joins the other person's thread. */
  inReplyTo?: string | null;
  /** Files the platform made itself, such as a signed agreement. */
  attachments?: MailAttachment[];
};

export type MailAttachment = { filename: string; contentType: string; content: Uint8Array };

/** Attachments are kept small: this is for a document, not for photos. */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const CONTENT_TYPE = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/;

/** A file name that can sit in a header: plain characters only, never a path or a line break. */
export function safeFilename(name: string) {
  const clean = name.replace(/[^A-Za-z0-9 ._-]/g, "").replace(/\s+/g, " ").replace(/^[ .]+/, "").trim().slice(0, 100);
  return clean || "attachment";
}

const wrap76 = (b64: string) => b64.replace(/(.{76})/g, "$1\r\n").replace(/\r\n$/, "");

const MESSAGE_ID = /^<[^<>\s]{3,240}>$/;

/** A Message-ID header value we are willing to echo back, or null. */
export function cleanMessageId(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  return MESSAGE_ID.test(v) ? v : null;
}

/** "Re: subject", without stacking a second "Re:". */
export function replySubject(subject: string) {
  const clean = subject.replace(/[\r\n]+/g, " ").trim() || "(no subject)";
  return /^re:/i.test(clean) ? clean : `Re: ${clean}`;
}

const ADDRESS = /^[^\s<>(),;:"\\@]+@[^\s<>(),;:"\\@]+\.[^\s<>(),;:"\\@]+$/;

export function isPlainAddress(value: string) {
  return value.length <= 254 && ADDRESS.test(value);
}

/** RFC 2047 encoded-words, so a subject with any character survives. */
function encodeHeader(value: string) {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const words: string[] = [];
  let chunk = "";
  for (const ch of clean) {
    if (Buffer.byteLength(chunk + ch, "utf8") > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

/** The message as RFC 822 text. Throws on an address that is not a plain address. */
export function buildMime(mail: PlainMail) {
  const everyone = [mail.from, ...mail.to];
  const bad = everyone.find((a) => !isPlainAddress(a));
  if (bad !== undefined || mail.to.length === 0) throw new Error("A message needs a sender and at least one plain address.");
  const body = Buffer.from(mail.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  const answers = cleanMessageId(mail.inReplyTo);
  // Only letters, digits and plain punctuation survive in a display name, so
  // it can never carry a second address or a header.
  const name = (mail.fromName ?? "").replace(/[^\p{L}\p{N} .'&!-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80);
  const from = name ? `${/^[\x20-\x7e]*$/.test(name) ? `"${name}"` : encodeHeader(name)} <${mail.from}>` : mail.from;
  const head = [
    `From: ${from}`,
    `To: ${mail.to.join(", ")}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    ...(answers ? [`In-Reply-To: ${answers}`, `References: ${answers}`] : []),
    "MIME-Version: 1.0",
  ];
  const plain = ['Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", body];
  // The body is always both, plain and formatted: mail apps show the best one they can.
  const alt = `=_alt_${Buffer.from(`${mail.subject}:${mail.body.length}`, "utf8").toString("hex").slice(0, 24)}_=`;
  const html = mail.html || emailHtml(textToHtml(mail.body));
  const text = [
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    ...plain,
    `--${alt}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(html, "utf8").toString("base64")),
    `--${alt}--`,
    "",
  ];
  const files = mail.attachments ?? [];
  if (!files.length) return [...head, ...text].join("\r\n");

  const total = files.reduce((n, a) => n + a.content.byteLength, 0);
  if (total > ATTACHMENT_MAX_BYTES) throw new Error("The attachments are too large to send.");
  const badType = files.find((a) => !CONTENT_TYPE.test(a.contentType));
  if (badType) throw new Error("An attachment has a content type that cannot be sent.");
  // The boundary cannot appear in the parts: every part is base64.
  const boundary = `=_part_${Buffer.from(`${mail.subject}:${total}:${files.length}`, "utf8").toString("hex").slice(0, 24)}_=`;
  const parts = files.flatMap((a) => {
    const name = safeFilename(a.filename);
    return [
      `--${boundary}`,
      `Content-Type: ${a.contentType}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap76(Buffer.from(a.content).toString("base64")),
    ];
  });
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, ...text, ...parts, `--${boundary}--`, ""].join("\r\n");
}

export function toRaw(mime: string) {
  return Buffer.from(mime, "utf8").toString("base64url");
}
