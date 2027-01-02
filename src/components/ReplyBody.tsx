import { useLayoutEffect, useMemo, useRef } from 'react';
import type React from 'react';
import { renderMd } from '../md';
import { hideHtmlWhileStreaming } from '../sandbox';
import { speak } from '../voice';

/** A tap on a marked phrase (<it>ciao</it>, Jan 1) reads just that phrase, in
 *  its own accent. */
function hearPhrase(e: React.MouseEvent) {
  const el = (e.target as Element).closest?.('.md-lang') as HTMLElement | null;
  if (!el) return;
  const code = el.dataset.lang;
  const words = el.textContent?.trim();
  if (!code || !words) return;
  speak(`<${code}>${words}</${code}>`);
}

/* An Eumae reply on the page (Dec 28, the send polish he picked in
 * /mock-send.html).
 *
 * A reply that was already there (a reload, another chat) is drawn once as
 * markdown and never moves. A reply streaming in right now is drawn as
 * markdown too, on every piece, so finishing changes nothing on screen; and
 * each word that is new fades in (220ms, ease-out), 20-25ms after the word
 * before it, the way Gemini's do.
 *
 * Only new words animate. Each piece rebuilds the reply's HTML from the whole
 * text so far, but a word that finished its fade is written back as plain
 * text, and a word still fading carries a negative delay that puts it exactly
 * where it was. So nothing old re-animates, and the number of animated spans
 * at any moment is the last few words, however long the reply is. */

const FADE_MS = 220;
const STAGGER_MS = 25;
/** However many words one piece brings, its words start within this window. */
const BATCH_MS = 360;
/** A word never waits longer than this to start, so a fast stream never
 *  builds a backlog (the reveal keeps up; words then fade in small groups). */
const MAX_LAG_MS = 120;

/** Close what the model has opened and not yet closed, so half a reply does
 *  not show `**` that turns into bold a moment later (the jump at the end). */
export function closeOpen(text: string): string {
  let t = text;
  const fences = (t.match(/^```/gm) || []).length;
  if (fences % 2) return t; // inside a code block: renderMd draws it as code already
  const noCode = t.replace(/`[^`\n]*`/g, '');
  if (((noCode.match(/\*\*/g) || []).length) % 2) {
    t = t.replace(/\*\*\s*$/, '');
    if (((t.replace(/`[^`\n]*`/g, '').match(/\*\*/g) || []).length) % 2) t += '**';
  }
  return t;
}

/** The words of a text node, spaces kept, so it can be split and put back. */
const SPLIT = /(\s+)/;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export default function ReplyBody({ text, streaming }: { text: string; streaming?: boolean }) {
  /* Live means it was still arriving when it first showed. A reply that was
     already whole (a reload, coming back to this chat) is plain markdown,
     drawn by React, memoized, and never animates. */
  const live = useRef(!!streaming).current;
  const html = useMemo(() => (live ? '' : renderMd(text)), [text, live]);
  const el = useRef<HTMLSpanElement>(null);
  /** When each word (by its place in the reply) started fading in. */
  const starts = useRef<number[]>([]);
  const lastHtml = useRef('');
  const cleanup = useRef(0);
  const settled = useRef(false);

  const shown = streaming ? hideHtmlWhileStreaming(text) : { text, making: false };

  useLayoutEffect(() => {
    if (!live) return;
    const host = el.current;
    if (!host) return;
    const src = streaming ? closeOpen(shown.text) : shown.text;
    const next = renderMd(src);
    if (next === lastHtml.current) {
      if (!streaming) settle(next);
      return;
    }
    lastHtml.current = next;
    settled.current = false;
    window.clearTimeout(cleanup.current);

    const tpl = document.createElement('template');
    tpl.innerHTML = next;
    const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    let total = 0;
    for (const n of nodes) for (const w of (n.data || '').split(SPLIT)) if (w && !/^\s+$/.test(w)) total++;
    const t = now();
    const known = starts.current.length;
    const fresh = Math.max(0, total - known);
    const gap = fresh > 1 ? Math.max(4, Math.min(STAGGER_MS, BATCH_MS / fresh)) : STAGGER_MS;
    let prev = known ? starts.current[known - 1] : -Infinity;
    for (let k = known; k < total; k++) {
      prev = Math.min(t + MAX_LAG_MS, Math.max(t, prev + gap));
      starts.current.push(prev);
    }

    let k = 0;
    for (const n of nodes) {
      const parts = (n.data || '').split(SPLIT);
      let anyFading = false;
      const marks: (number | null)[] = parts.map((w) => {
        if (!w || /^\s+$/.test(w)) return null;
        const s = starts.current[k++];
        if (s === undefined || t - s >= FADE_MS) return null;
        anyFading = true;
        return s - t;
      });
      if (!anyFading) continue;
      const frag = document.createDocumentFragment();
      let plain = '';
      parts.forEach((w, i) => {
        const d = marks[i];
        if (d === null) {
          plain += w;
          return;
        }
        if (plain) frag.appendChild(document.createTextNode(plain));
        plain = '';
        const span = document.createElement('span');
        span.className = 'w';
        span.style.animationDelay = `${Math.round(d)}ms`;
        span.textContent = w;
        frag.appendChild(span);
      });
      if (plain) frag.appendChild(document.createTextNode(plain));
      n.replaceWith(frag);
    }
    host.replaceChildren(tpl.content);

    if (!streaming) settle(next);
  });

  /** Once the reply has finished and its last word has faded in, put it back
   *  as plain markdown: no spans or finished animations left behind. */
  function settle(final: string) {
    if (settled.current) return;
    settled.current = true;
    const last = starts.current.length ? starts.current[starts.current.length - 1] : 0;
    window.clearTimeout(cleanup.current);
    cleanup.current = window.setTimeout(() => {
      if (el.current && lastHtml.current === final) el.current.innerHTML = final;
    }, Math.max(0, last + FADE_MS - now()) + 40);
  }

  useLayoutEffect(() => () => window.clearTimeout(cleanup.current), []);

  if (!live) return <span className="md" onClick={hearPhrase} dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <>
      <span className="md" ref={el} onClick={hearPhrase} />
      {shown.making ? <div className="bubbleNote">Making it in the Sandbox…</div> : null}
    </>
  );
}
