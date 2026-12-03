"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

// A small formatted-text box: bold, italic, underline, text size and color,
// lists, links, tables, undo and redo. It posts two fields with its form:
// `<name>` (the words alone) and `<name>_html` (the formatting). The server
// never trusts the HTML; it is rebuilt from an allow-list in lib/mail/rich.ts
// before anything is sent.
//
// A signature, when given, sits at the bottom in its own block. Text added
// with append() goes above it, and clear() puts it back.

export type RichTextHandle = {
  /** Adds plain text after what is already there. */
  append: (text: string) => void;
  clear: () => void;
  focus: () => void;
};

// The browser's own size steps (execCommand fontSize); the server maps them to pixels.
const SIZES = [
  { label: "Small", value: "2" },
  { label: "Normal", value: "3" },
  { label: "Large", value: "5" },
  { label: "Huge", value: "6" },
] as const;
const COLORS = [
  { label: "Black", value: "#1a1a1a" },
  { label: "Gray", value: "#6b7280" },
  { label: "Red", value: "#b91c1c" },
  { label: "Orange", value: "#c2410c" },
  { label: "Green", value: "#15803d" },
  { label: "Blue", value: "#1d4ed8" },
  { label: "Purple", value: "#7e22ce" },
] as const;

const SIG = "[data-sig]";
const withSignature = (signature: string | undefined) =>
  signature ? `<div><br></div><div><br></div><div data-sig="1">${signature}</div>` : "";

function escape(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Starting HTML for words that are already written, with the signature below them. */
export function startingHtml(text: string, signature?: string) {
  const lines = text.split("\n").map((l) => `<div>${escape(l) || "<br>"}</div>`).join("");
  return `${lines}${signature ? `<div><br></div><div data-sig="1">${signature}</div>` : ""}`;
}
const tool = "inline-flex min-h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm hover:bg-surface hover:text-accent";

export const RichText = forwardRef<
  RichTextHandle,
  {
    name: string;
    label: string;
    rows?: number;
    /** Told the words the person wrote, without the signature. */
    onText?: (text: string) => void;
    /** Cleaned HTML put at the bottom of the box (lib/mail/rich.ts cleanHtml). */
    signature?: string;
    /** Cleaned HTML the box starts with, for editing something saved. */
    initialHtml?: string;
  }
>(
  function RichText({ name, label, rows = 8, onText, signature, initialHtml }, ref) {
    const box = useRef<HTMLDivElement>(null);
    const start = initialHtml ?? withSignature(signature);
    const [html, setHtml] = useState(initialHtml ?? "");
    const [text, setText] = useState("");
    const [linking, setLinking] = useState(false);
    const [tabling, setTabling] = useState(false);
    const [rowsWanted, setRowsWanted] = useState(2);
    const [colsWanted, setColsWanted] = useState(2);
    const [address, setAddress] = useState("");
    const range = useRef<Range | null>(null);
    const [startHtml] = useState(() => ({ __html: start }));

    function sync() {
      const el = box.current;
      if (!el) return;
      const words = el.innerText.replace(/ /g, " ");
      // What the person wrote, apart from the signature: an email that is only a signature is empty.
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll(SIG).forEach((n) => n.remove());
      const own = (copy.textContent ?? "").replace(/ /g, " ");
      const filled = !!own.trim() || !!copy.querySelector("table");
      setHtml(filled ? el.innerHTML : "");
      setText(filled ? words : "");
      onText?.(el.querySelector(SIG) ? own : words);
    }

    // A box that starts with words in it posts them even if nobody types.
    useEffect(() => {
      if (initialHtml) sync();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useImperativeHandle(ref, () => ({
      append(more: string) {
        const el = box.current;
        if (!el) return;
        const lines = more.split("\n").map((l) => `<div>${escape(l) || "<br>"}</div>`).join("");
        const sig = el.querySelector(SIG);
        if (sig) {
          // Above the signature, after whatever is already written.
          const copy = el.cloneNode(true) as HTMLElement;
          copy.querySelectorAll(SIG).forEach((n) => n.remove());
          const written = (copy.textContent ?? "").trim();
          if (!written) {
            while (el.firstChild && el.firstChild !== sig) el.removeChild(el.firstChild);
          }
          sig.insertAdjacentHTML("beforebegin", `${written ? "<div><br></div>" : ""}${lines}<div><br></div>`);
        } else {
          el.innerHTML = el.innerText.trim() ? `${el.innerHTML}<div><br></div>${lines}` : lines;
        }
        sync();
      },
      clear() {
        if (box.current) box.current.innerHTML = withSignature(signature);
        sync();
      },
      focus() {
        box.current?.focus();
      },
    }));

    function run(command: string, value?: string) {
      box.current?.focus();
      document.execCommand(command, false, value);
      sync();
    }

    function keep() {
      const sel = window.getSelection();
      range.current = sel && sel.rangeCount && box.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    }

    function addTable() {
      const r = Math.min(Math.max(rowsWanted, 1), 20);
      const c = Math.min(Math.max(colsWanted, 1), 8);
      setTabling(false);
      box.current?.focus();
      const sel = window.getSelection();
      if (range.current && sel) {
        sel.removeAllRanges();
        sel.addRange(range.current);
      }
      const row = `<tr>${"<td><br></td>".repeat(c)}</tr>`;
      document.execCommand("insertHTML", false, `<table><tbody>${row.repeat(r)}</tbody></table><div><br></div>`);
      sync();
    }

    function startLink() {
      keep();
      setAddress("");
      setLinking(true);
    }

    function addLink() {
      const typed = address.trim();
      const href = /^(https?:\/\/|mailto:)/i.test(typed) ? typed : typed.includes("@") && !typed.includes("/") ? `mailto:${typed}` : `https://${typed}`;
      setLinking(false);
      if (!typed) return;
      box.current?.focus();
      const sel = window.getSelection();
      if (range.current && sel) {
        sel.removeAllRanges();
        sel.addRange(range.current);
      }
      if (sel && !sel.isCollapsed) document.execCommand("createLink", false, href);
      else document.execCommand("insertHTML", false, `<a href="${escape(href).replace(/"/g, "&quot;")}">${escape(typed)}</a>`);
      sync();
    }

    return (
      <div className="rounded-lg border border-line bg-surface-2 focus-within:border-accent">
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-line px-1.5 py-1 text-muted">
          <button type="button" className={`${tool} font-bold`} aria-label="Bold" title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => run("bold")}>B</button>
          <button type="button" className={`${tool} italic`} aria-label="Italic" title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => run("italic")}>I</button>
          <button type="button" className={`${tool} underline`} aria-label="Underline" title="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => run("underline")}>U</button>
          <span aria-hidden className="mx-1 h-5 w-px bg-line" />
          <button type="button" className={tool} aria-label="Bulleted list" title="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => run("insertUnorderedList")}>• List</button>
          <button type="button" className={tool} aria-label="Numbered list" title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => run("insertOrderedList")}>1. List</button>
          <span aria-hidden className="mx-1 h-5 w-px bg-line" />
          <select
            aria-label="Text size"
            title="Text size"
            value=""
            onChange={(e) => e.target.value && run("fontSize", e.target.value)}
            className="min-h-8 rounded-md bg-transparent px-1 text-sm hover:text-accent"
          >
            <option value="">Size</option>
            {SIZES.map((z) => (
              <option key={z.value} value={z.value}>{z.label}</option>
            ))}
          </select>
          <span role="group" aria-label="Text color" className="inline-flex items-center gap-0.5 px-1">
            {COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={`${c.label} text`}
                title={`${c.label} text`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run("foreColor", c.value)}
                className="size-5 rounded-full border border-line hover:scale-110"
                style={{ backgroundColor: c.value }}
              />
            ))}
          </span>
          <span aria-hidden className="mx-1 h-5 w-px bg-line" />
          <button type="button" className={tool} aria-label="Link" title="Link" onMouseDown={(e) => e.preventDefault()} onClick={startLink}>Link</button>
          <button type="button" className={tool} aria-label="Table" title="Table" onMouseDown={(e) => e.preventDefault()} onClick={() => { keep(); setTabling(true); }}>Table</button>
          <button type="button" className={tool} aria-label="Remove formatting" title="Remove formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => { run("removeFormat"); run("unlink"); }}>Clear</button>
          <span aria-hidden className="mx-1 h-5 w-px bg-line" />
          <button type="button" className={tool} aria-label="Undo" title="Undo" onMouseDown={(e) => e.preventDefault()} onClick={() => run("undo")}>Undo</button>
          <button type="button" className={tool} aria-label="Redo" title="Redo" onMouseDown={(e) => e.preventDefault()} onClick={() => run("redo")}>Redo</button>
        </div>
        {linking && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
            <input
              autoFocus
              type="text"
              inputMode="url"
              aria-label="Link address"
              placeholder="https://… or an email address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addLink();
                }
                if (e.key === "Escape") setLinking(false);
              }}
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1.5 text-sm"
            />
            <button type="button" onClick={addLink} className="rounded-md border border-line px-2.5 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">Add link</button>
            <button type="button" onClick={() => setLinking(false)} className="text-sm text-muted hover:text-accent">Cancel</button>
          </div>
        )}
        {tabling && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm">
            <label className="flex items-center gap-1.5">
              Rows
              <input type="number" min={1} max={20} value={rowsWanted} onChange={(e) => setRowsWanted(Number(e.target.value) || 1)} className="w-16 rounded-md border border-line bg-surface px-2 py-1.5" />
            </label>
            <label className="flex items-center gap-1.5">
              Columns
              <input type="number" min={1} max={8} value={colsWanted} onChange={(e) => setColsWanted(Number(e.target.value) || 1)} className="w-16 rounded-md border border-line bg-surface px-2 py-1.5" />
            </label>
            <button type="button" onClick={addTable} className="rounded-md border border-line px-2.5 py-1.5 font-semibold hover:border-accent hover:text-accent">Add table</button>
            <button type="button" onClick={() => setTabling(false)} className="text-muted hover:text-accent">Cancel</button>
          </div>
        )}
        <div
          ref={box}
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          contentEditable
          suppressContentEditableWarning
          // Set once: the object never changes, so React leaves the box alone and typing is never overwritten.
          dangerouslySetInnerHTML={startHtml}
          onInput={sync}
          onBlur={sync}
          onPaste={(e) => {
            // Pasted text comes in as plain words; formatting is added here.
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          style={{ minHeight: `${rows * 1.5}rem` }}
          className="max-h-[32rem] overflow-y-auto rounded-b-lg bg-surface-3 px-3 py-2 text-sm outline-none [overflow-wrap:anywhere] [&_a]:text-accent [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_table]:my-1 [&_table]:border-collapse [&_td]:min-w-16 [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_th]:border [&_th]:border-line [&_th]:px-2 [&_th]:py-1"
        />
        <input type="hidden" name={name} value={text} />
        <input type="hidden" name={`${name}_html`} value={html} />
      </div>
    );
  },
);
