import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNav, type Ref } from '../../../nav';
import { openMenu, useMenu } from '../../../menus';
import { Card, keepKeyboard } from './card';
import { BACK, CHEV_R, P, Svg } from './icons';
import { LIB_TABS, TAB_ICON, libRows, type LibRow, type LibTab } from './libraryItems';

/* MENU 1: the + card — what goes into this message (approved mock,
 * public/mock-menus.html at 006af64, "MENU 1").
 *
 * Camera / Photos / Files open the phone's own pickers through the app's one
 * file input (App.tsx onFile → saveUpload → attach). Library, Connectors and
 * Skills are pages with one shared multi-select: tick as many as you like,
 * then Attach N, and each becomes a chip above the input (nav refs).
 *
 * Motion: the card grows out of the + button (his ask, Dec 28). The box's own
 * edges travel from the button's rect to the card's — a background layer's
 * inset and the content's clip-path, never a scale — so the text is full size
 * and crisp the whole way and is uncovered as the box grows. Close (his fix,
 * Dec 28) is not the reverse: box and content fade out together over 180ms
 * while the card shrinks only a little toward the +, so there is never an
 * empty box. CSS transitions carry it, so a tap mid-way reopens from where it
 * is. menus.css "+ card grows from the + button". */

/** Every app Eumae can connect, as the mock lists them. No connector backend
 *  exists yet, so none is connected and Connect says so. */
const APPS = [
  { k: 'gmail', n: 'Gmail', ic: 'mail', d: 'Read, search and draft email' },
  { k: 'cal', n: 'Calendar', ic: 'Events', d: 'See and add events' },
  { k: 'drive', n: 'Google Drive', ic: 'drive', d: 'Find and make docs' },
  { k: 'outlook', n: 'Outlook Mail', ic: 'outlook', d: 'Read and draft email' },
  { k: 'outcal', n: 'Outlook Calendar', ic: 'outcal', d: 'Book work meetings' },
  { k: 'notion', n: 'Notion', ic: 'notion', d: 'Search and write pages' },
  { k: 'slack', n: 'Slack', ic: 'slack', d: 'Catch up and message' },
  { k: 'github', n: 'GitHub', ic: 'github', d: 'Repos, issues, PRs' },
  { k: 'spotify', n: 'Spotify', ic: 'spotify', d: 'Music and playlists' },
  { k: 'health', n: 'Apple Health', ic: 'health', d: 'Steps, sleep, workouts' },
  { k: 'finance', n: 'Finance', ic: 'bank', d: 'Bank balances, spending' },
];

interface Picked {
  key: string;
  ref: Ref;
}

const CLOSE_MS = 200; // the 180ms fade, plus a frame

export default function PlusMenu() {
  const { attach, pickFile, notify, openSettings } = useNav();
  const menu = useMenu();
  const open = menu === 'plus';
  const cardRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLElement>(null);
  const plus = useRef<Card | null>(null);
  const swipeDy = useRef<number | null>(null);
  const addCard = useRef<Card | null>(null);
  const [sel, setSel] = useState<Picked[]>([]);
  const [tab, setTab] = useState<LibTab>('Tasks');
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addQ, setAddQ] = useState('');
  /* Bumped each time the card opens, so the Library reads the stores fresh. */
  const [ver, setVer] = useState(0);

  /* ── Sizing (mock: availH, fitPlus, pickH, sizeList) ── */
  const foot = () => cardRef.current?.closest('.chatFoot') as HTMLElement | null;
  const availH = useCallback(() => {
    const f = foot();
    const footTop = f ? f.getBoundingClientRect().top : window.innerHeight - 80;
    return Math.max(260, footTop - 70 - 16);
  }, []);
  const pickH = useCallback(
    (n?: string, pg?: HTMLElement | null) => {
      const cap = Math.min(500, availH());
      if (n && n !== 'lib' && pg) {
        const L = pg.querySelector<HTMLElement>('.list');
        if (L) L.style.maxHeight = '';
        pg.style.height = '';
        return Math.min(pg.offsetHeight, cap);
      }
      return cap;
    },
    [availH],
  );
  const sizeList = useCallback(
    (n: string) => {
      const p = plus.current?.page(n);
      if (!p) return;
      const L = p.querySelector<HTMLElement>('.list');
      if (!L) return;
      const h = parseFloat(p.style.height) || pickH();
      let used = 0;
      Array.prototype.forEach.call(p.children, (c: HTMLElement) => {
        if (c !== L) used += c.offsetHeight;
      });
      L.style.maxHeight = Math.max(120, h - used) + 'px';
    },
    [pickH],
  );
  const fitPlus = useCallback(() => {
    document.documentElement.style.setProperty('--plusMax', availH() + 'px');
    const c = plus.current;
    if (!c || c.cur() === 'main') return;
    const n = c.cur();
    const pg = c.page(n);
    if (!pg) return;
    const h = pickH(n, pg);
    pg.style.height = h + 'px';
    c.el.style.height = h + 'px';
    sizeList(n);
  }, [availH, pickH, sizeList]);

  /* ── The cards ── */
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const c = new Card(el, {
      dismiss: 'down',
      fixH: (n, pg) => pickH(n, pg),
      close: (swiped, dy) => {
        /* A swipe ends where the finger left it: keep that spot and fade from
           there (card.ts has just cleared them; nothing has painted since). */
        if (swiped) {
          swipeDy.current = dy;
          el.style.transform = 'translateY(' + dy + 'px)';
          el.style.opacity = String(Math.max(0.35, 1 - Math.abs(dy) / 320));
        }
        openMenu(null);
      },
      onReset: () => {
        setSel([]);
        setQ('');
        el.classList.remove('hasSel');
      },
    });
    const go = c.go.bind(c);
    c.go = (n: string) => {
      go(n);
      const p = c.page(n);
      if (p && p.querySelector('.list')) sizeList(n);
    };
    plus.current = c;
    const offKeep = keepKeyboard(el);
    return () => {
      c.destroy();
      offKeep();
    };
  }, [pickH, sizeList]);
  useLayoutEffect(() => {
    const el = addRef.current;
    if (!el) return;
    const c = new Card(el, { dismiss: 'down', close: () => setAddOpen(false) });
    addCard.current = c;
    const offKeep = keepKeyboard(el);
    return () => {
      c.destroy();
      offKeep();
    };
  }, []);

  /* The growth's start and end: the + button's rect, as insets of the card's
     own box (padding box; the card keeps a transparent 1px border so its
     content sits exactly where the mock's does). Layout offsets for the card,
     so a swipe's leftover translate doesn't skew them; the button as seen. */
  const setGrow = useCallback(() => {
    const el = cardRef.current;
    const wrap = el?.offsetParent as HTMLElement | null;
    const btn = document.querySelector<HTMLElement>('.cmp .cmpPlus');
    if (!el || !wrap || !btn) return;
    const w = wrap.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const L = w.left + el.offsetLeft + el.clientLeft;
    const T = w.top + el.offsetTop + el.clientTop;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const bt = b.top - T;
    const bl = b.left - L;
    const br = L + W - b.right;
    const bb = T + H - b.bottom;
    const s = el.style;
    s.setProperty('--bt', bt.toFixed(1) + 'px');
    s.setProperty('--bl', bl.toFixed(1) + 'px');
    s.setProperty('--br', br.toFixed(1) + 'px');
    s.setProperty('--bb', bb.toFixed(1) + 'px');
    /* The content's clip can't reach outside its own box: the part of the
       button's rect that lies inside it (an edge line when the button is
       below the card, which it is). */
    s.setProperty('--ct', Math.min(Math.max(bt, 0), H).toFixed(1) + 'px');
    s.setProperty('--cl', Math.min(Math.max(bl, 0), W).toFixed(1) + 'px');
    s.setProperty('--cr', Math.min(Math.max(br, 0), W).toFixed(1) + 'px');
    s.setProperty('--cb', Math.min(Math.max(bb, 0), H).toFixed(1) + 'px');
  }, []);

  /* Closing: hold the box and the content's clip exactly where they are now
     (full size, or wherever a mid-way open had them), so only the card's own
     fade and slight shrink move. */
  const freeze = useCallback(() => {
    const el = cardRef.current;
    const bg = el?.querySelector<HTMLElement>('.mnPlusBg');
    const inn = el?.querySelector<HTMLElement>('.mnPlusIn');
    if (!el || !bg || !inn) return;
    const s = el.style;
    const b = getComputedStyle(bg);
    s.setProperty('--bt', b.top);
    s.setProperty('--br', b.right);
    s.setProperty('--bb', b.bottom);
    s.setProperty('--bl', b.left);
    s.setProperty('--brr', b.borderTopLeftRadius);
    const cp = getComputedStyle(inn).clipPath || '';
    const m = /inset\(([^)]*)\)/.exec(cp);
    let v = [0, 0, 0, 0];
    let r = 25;
    if (m) {
      const [box, rad] = m[1].split('round');
      const n = (box.match(/-?[\d.]+/g) || []).map(Number);
      if (n.length) v = [n[0], n[1] ?? n[0], n[2] ?? n[0], n[3] ?? n[1] ?? n[0]];
      const rn = rad && rad.match(/-?[\d.]+/);
      if (rn) r = Number(rn[0]);
    }
    s.setProperty('--ct', v[0] + 'px');
    s.setProperty('--cr', v[1] + 'px');
    s.setProperty('--cb', v[2] + 'px');
    s.setProperty('--cl', v[3] + 'px');
    s.setProperty('--crr', r + 'px');
  }, []);

  /* At rest the box waits on the + button, so nothing is ever mid-way. */
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    el.classList.add('mnSnap');
    setGrow();
    void el.offsetWidth;
    el.classList.remove('mnSnap');
  }, [setGrow]);

  /* Open and close, from the menus store (mock: setPlus). */
  const wasOpen = useRef(false);
  const closing = useRef(0);
  useLayoutEffect(() => {
    const el = cardRef.current;
    const c = plus.current;
    if (!el || !c) return;
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    const root = document.documentElement.classList;
    if (open) {
      const mid = !!closing.current;
      window.clearTimeout(closing.current);
      closing.current = 0;
      window.clearTimeout(c._r);
      root.remove('mnPlusClosing');
      swipeDy.current = null;
      if (!mid) {
        /* From rest: start exactly on the button, with nothing animating
           toward it first; the card itself is there at once (mnFresh). */
        c.reset();
        fitPlus();
        el.classList.add('mnSnap');
        el.style.transform = '';
        el.style.opacity = '';
        setGrow();
        void el.offsetWidth;
        el.classList.remove('mnSnap');
        el.classList.add('mnFresh');
      } else {
        /* Mid-close: back up from wherever it is (a swipe's leftover spot
           eases home on the card's own transform transition). */
        el.style.transform = '';
        el.style.opacity = '';
      }
      setVer((v) => v + 1);
      el.classList.add('open');
    } else {
      setAddOpen(false);
      freeze();
      el.classList.remove('open', 'mnFresh');
      if (swipeDy.current !== null) el.style.opacity = '0';
      root.add('mnPlusClosing');
      closing.current = window.setTimeout(() => {
        closing.current = 0;
        root.remove('mnPlusClosing');
        if (!c.isOpen()) {
          /* Hidden now: drop a swipe's leftovers without animating. */
          swipeDy.current = null;
          el.classList.add('mnSnap');
          el.style.transform = '';
          el.style.opacity = '';
          void el.offsetWidth;
          el.classList.remove('mnSnap');
          c.reset();
        }
      }, CLOSE_MS);
    }
  }, [open, fitPlus, setGrow, freeze]);

  /* While open: follow the keyboard and the window; only a part that really
     overflows takes vertical touch (mock: markScroll); a tap on the composer
     area outside the card closes it. */
  useEffect(() => {
    if (!open) return;
    const el = cardRef.current!;
    const mark = () =>
      el.querySelectorAll<HTMLElement>('.list, .pg[data-pg=main]').forEach((l) => l.classList.toggle('scrolls', l.scrollHeight > l.clientHeight + 1));
    const iv = window.setInterval(mark, 250);
    /* The Add connectors sheet sits on the keyboard (mock: --kbdH). */
    const kbd = () => {
      const vv = window.visualViewport;
      const h = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      document.documentElement.style.setProperty('--kbdH', (h > 80 ? Math.round(h) : 0) + 'px');
    };
    kbd();
    const onResize = () => {
      kbd();
      fitPlus();
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    const f = foot();
    const onFoot = (e: MouseEvent) => {
      const t = e.target as Element;
      if (el.contains(t) || t.closest('.cmpPlus') || t.closest('.attachChip')) return;
      openMenu(null);
    };
    f?.addEventListener('click', onFoot);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      f?.removeEventListener('click', onFoot);
    };
  }, [open, fitPlus]);

  /* ── Multi-select: one shared set across Library and Skills ── */
  const isPicked = (k: string) => sel.some((x) => x.key === k);
  const toggle = (row: { key: string; ref: Ref }) =>
    setSel((s) => (s.some((x) => x.key === row.key) ? s.filter((x) => x.key !== row.key) : [...s, { key: row.key, ref: row.ref }]));
  /* The bar's arrival grows or shrinks the card smoothly on the main page
     (mock: syncSel). */
  const hadSel = useRef(false);
  useLayoutEffect(() => {
    const el = cardRef.current;
    const c = plus.current;
    if (!el || !c) return;
    const has = sel.length > 0;
    if (has === hadSel.current) return;
    hadSel.current = has;
    if (!c.isOpen()) {
      el.classList.toggle('hasSel', has);
      return;
    }
    if (c.cur() === 'main') {
      const pg = c.page('main')!;
      el.style.height = el.offsetHeight + 'px';
      el.classList.toggle('hasSel', has);
      const h1 = pg.offsetHeight;
      void el.offsetWidth;
      el.style.height = h1 + 'px';
      window.setTimeout(() => {
        if (c.cur() === 'main') el.style.height = '';
      }, 320);
    } else {
      el.classList.toggle('hasSel', has);
      fitPlus();
    }
  }, [sel.length, fitPlus]);
  const flushSel = () => {
    sel.forEach((x) => attach(x.ref));
    setSel([]);
  };

  /* Tiles act at once; anything already picked goes along, so nothing is lost. */
  const tile = (kind: 'camera' | 'photos' | 'files') => {
    flushSel();
    openMenu(null);
    pickFile(kind);
  };

  /* ── Library ── */
  const allRows = useMemo(() => {
    if (!open) return null;
    const m = {} as Record<LibTab, LibRow[]>;
    for (const t of LIB_TABS) m[t] = libRows(t);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ver]);
  const query = q.trim().toLowerCase();
  const libItems: { row: LibRow; sub: string }[] = !allRows
    ? []
    : query
      ? LIB_TABS.flatMap((t) =>
          allRows[t].filter((r) => r.title.toLowerCase().includes(query)).map((r) => ({ row: r, sub: t.replace(/s$/, '') + ' · ' + r.sub })),
        )
      : allRows[tab].map((r) => ({ row: r, sub: r.sub }));

  const addList = APPS.filter((a) => !addQ.trim() || (a.n + ' ' + a.d).toLowerCase().includes(addQ.trim().toLowerCase()));

  /* The Add connectors sheet (mock: setAdd). */
  useEffect(() => {
    const el = addRef.current;
    if (!el) return;
    el.classList.toggle('open', addOpen);
    document.documentElement.classList.toggle('mnAddOpen', addOpen);
    if (addOpen) {
      setAddQ('');
      const L = el.querySelector('.list');
      if (L) L.scrollTop = 0;
    } else (el.querySelector('input') as HTMLInputElement | null)?.blur();
  }, [addOpen]);

  const back = (
    <button className="back" aria-label="Back" onClick={() => plus.current?.back()}>
      <P d={BACK} />
    </button>
  );

  return (
    <>
      <section className="mnCard" id="mnPlus" ref={cardRef} aria-label="Add to this message">
        <div className="mnPlusBg" aria-hidden="true" />
        <div className="mnPlusIn">
          <div className="pg cur" data-pg="main">
            <div className="tiles">
              <button className="tile" onClick={() => tile('camera')}>
                <span className="tb">
                  <Svg k="camera" />
                </span>
                Camera
              </button>
              <button className="tile" onClick={() => tile('photos')}>
                <span className="tb">
                  <Svg k="photos" />
                </span>
                Photos
              </button>
              <button className="tile" onClick={() => tile('files')}>
                <span className="tb">
                  <Svg k="files" />
                </span>
                Files
              </button>
            </div>
            <div className="div" />
            <div className="rows">
              <button className="r" onClick={() => plus.current?.go('lib')}>
                <Svg k="lib" c="ri" />
                <span className="rl">Library</span>
                <P d={CHEV_R} c="cv" />
              </button>
              <button className="r" onClick={() => plus.current?.go('conns')}>
                <Svg k="plug" c="ri" />
                <span className="rl">Connectors</span>
                <P d={CHEV_R} c="cv" />
              </button>
              <button className="r" onClick={() => plus.current?.go('skills')}>
                <Svg k="skill" c="ri" />
                <span className="rl">Skills</span>
                <P d={CHEV_R} c="cv" />
              </button>
            </div>
          </div>

          <div className="pg" data-pg="lib" hidden>
            <div className="ph">
              {back}
              <h3>Library</h3>
            </div>
            <div className="pk">
              <div className="hint">Tap to pick as many as you like, then Attach.</div>
              <div className="srch">
                <Svg k="search" />
                <input className="field" placeholder="Search your library" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </div>
            <div className="list">
              <div className="lbl">In Eumae</div>
              <div className="tabs" hidden={!!query}>
                {LIB_TABS.map((t) => (
                  <button
                    key={t}
                    aria-pressed={t === tab}
                    onClick={(e) => {
                      setTab(t);
                      e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div>
                {libItems.length ? (
                  libItems.map(({ row, sub }) => (
                    <button key={row.key} className={'r pickable' + (isPicked(row.key) ? ' picked' : '')} aria-pressed={isPicked(row.key)} onClick={() => toggle(row)}>
                      <Svg k={TAB_ICON[row.tab]} c="ri" />
                      <span className="rl">
                        {row.title}
                        <small>{sub}</small>
                      </span>
                      <span className="sel">
                        <Svg k="check" />
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="empt">{query ? `Nothing in Eumae matches “${q.trim()}”` : 'Nothing here yet'}</div>
                )}
              </div>
            </div>
          </div>

          <div className="pg" data-pg="conns" hidden>
            <div className="ph">
              {back}
              <h3>Connectors</h3>
            </div>
            <div className="list">
              <div className="lbl">Connected</div>
              <div className="empt">No apps connected yet</div>
              <button className="r addc" onClick={() => setAddOpen(true)}>
                <Svg k="New" c="ri" />
                <span className="rl">Add connectors</span>
              </button>
              <button
                className="r"
                onClick={() => {
                  openMenu(null);
                  openSettings('connectors');
                }}
              >
                <Svg k="gear" c="ri" />
                <span className="rl">Manage in Settings</span>
                <P d={CHEV_R} c="cv" />
              </button>
            </div>
          </div>

          <div className="pg" data-pg="skills" hidden>
            <div className="ph">
              {back}
              <h3>Skills</h3>
            </div>
            {/* No skills store exists yet (Settings → Skills holds only the
                web-search switch), so this is the honest empty state. */}
            <div className="list">
              <div className="empt">Nothing here yet</div>
            </div>
          </div>

          <div className="selBar">
            <button className="selClr" onClick={() => setSel([])}>
              Clear
            </button>
            <button
              className="btnA selGo"
              onClick={() => {
                flushSel();
                openMenu(null);
              }}
            >
              Attach {sel.length || 1}
            </button>
          </div>
        </div>
      </section>

      {createPortal(
        <>
          <div className="mnAddScrim" onClick={(e) => (e.stopPropagation(), setAddOpen(false))} />
          <section className="mnCard" id="mnAdd" ref={addRef} aria-label="Add connectors">
            <div className="pg cur" data-pg="main">
              <div className="grab" />
              <h3 className="shHd">Add connectors</h3>
              <div className="pk">
                <div className="srch">
                  <Svg k="search" />
                  <input className="field" placeholder="Search apps" autoComplete="off" value={addQ} onChange={(e) => setAddQ(e.target.value)} />
                </div>
              </div>
              <div className="list">
                {addList.length ? (
                  addList.map((a) => (
                    <div key={a.k} className="r ad" role="button" onClick={() => notify('Connectors are coming soon')}>
                      <span className="appIc">
                        <Svg k={a.ic} />
                      </span>
                      <span className="rl">
                        {a.n}
                        <small>{a.d}</small>
                      </span>
                      <button className="pill">Connect</button>
                    </div>
                  ))
                ) : (
                  <div className="empt">{`No apps match “${addQ.trim()}”`}</div>
                )}
              </div>
            </div>
          </section>
        </>,
        document.body,
      )}
    </>
  );
}
