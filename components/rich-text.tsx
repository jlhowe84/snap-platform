"use client";

import { forwardRef, useImperativeHandle, useRef, useState } from "react";

// A small formatted-text box: bold, italic, underline, lists and links. It
// posts two fields with its form: `<name>` (the words alone) and
// `<name>_html` (the formatting). The server never trusts the HTML; it is
// rebuilt from an allow-list in lib/mail/rich.ts before anything is sent.

export type RichTextHandle = {
  /** Adds plain text after what is already there. */
  append: (text: string) => void;
  clear: () => void;
  focus: () => void;
};

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tool = "inline-flex min-h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm hover:bg-surface hover:text-accent";

export const RichText = forwardRef<RichTextHandle, { name: string; label: string; rows?: number; onText?: (text: string) => void }>(
  function RichText({ name, label, rows = 8, onText }, ref) {
    const box = useRef<HTMLDivElement>(null);
    const [html, setHtml] = useState("");
    const [text, setText] = useState("");
    const [linking, setLinking] = useState(false);
    const [address, setAddress] = useState("");
    const range = useRef<Range | null>(null);

    function sync() {
      const el = box.current;
      if (!el) return;
      const words = el.innerText.replace(/ /g, " ");
      setHtml(words.trim() ? el.innerHTML : "");
      setText(words);
      onText?.(words);
    }

    useImperativeHandle(ref, () => ({
      append(more: string) {
        const el = box.current;
        if (!el) return;
        const lines = more.split("\n").map((l) => `<div>${escape(l) || "<br>"}</div>`).join("");
        el.innerHTML = el.innerText.trim() ? `${el.innerHTML}<div><br></div>${lines}` : lines;
        sync();
      },
      clear() {
        if (box.current) box.current.innerHTML = "";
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

    function startLink() {
      const sel = window.getSelection();
      range.current = sel && sel.rangeCount && box.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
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
          <button type="button" className={tool} aria-label="Link" title="Link" onMouseDown={(e) => e.preventDefault()} onClick={startLink}>Link</button>
          <button type="button" className={tool} aria-label="Remove formatting" title="Remove formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => { run("removeFormat"); run("unlink"); }}>Clear</button>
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
        <div
          ref={box}
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          contentEditable
          suppressContentEditableWarning
          onInput={sync}
          onBlur={sync}
          onPaste={(e) => {
            // Pasted text comes in as plain words; formatting is added here.
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          style={{ minHeight: `${rows * 1.5}rem` }}
          className="max-h-[32rem] overflow-y-auto px-3 py-2 text-sm outline-none [overflow-wrap:anywhere] [&_a]:text-accent [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
        />
        <input type="hidden" name={name} value={text} />
        <input type="hidden" name={`${name}_html`} value={html} />
      </div>
    );
  },
);
