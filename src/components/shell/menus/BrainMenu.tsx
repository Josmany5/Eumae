import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNav, type Thinking } from '../../../nav';
import { openMenu, setChat, setPrefs, setWeb, useBrain, useMenu, writeStored, type BrainPrefs } from '../../../menus';
import { getRoles } from '../../../roles';
import { VOICES, SPEEDS, storedSpeed, storedVoice } from '../../../voices';
import { VOICE_LANGS, storedVoiceLang } from '../../../voiceLang';
import { Card } from './card';
import { BACK, CHEV_D, CHEV_R, P, Svg } from './icons';

/* MENU 2: "Eumae ▾" — how Eumae thinks in this chat (approved mock,
 * public/mock-menus.html at 006af64, "MENU 2: the brain"). The title sits in
 * the top bar; the card drops from under it. Motion is the mock's, unchanged.
 *
 * Wiring (his brief, Dec 28): Model → turn.model, Personality → turn.role,
 * Thinking → turn.thinking (Auto is Balanced; "Auto" exists only here), Voice,
 * speed and Language → the app's existing voice settings (eumae:voice,
 * eumae:voiceSpeed, eumae:voiceLang). Web search → Settings' own switch
 * (eumae:skill-websearch). Everything else is kept on the client only — see
 * src/menus.ts for which and the TODO-backend notes. Mode is not shown;
 * turn.mode stays at its default. */

type Think = 'Auto' | 'Quick' | 'Deep';
const thinkOf = (t: Thinking): Think => (t === 'Quick' ? 'Quick' : t === 'Deep' ? 'Deep' : 'Auto');
const thinkTo = (t: Think): Thinking => (t === 'Auto' ? 'Balanced' : t);

const DESC: Record<string, Record<string, string>> = {
  model: { Auto: 'Fast and light for everyday', Best: 'Strongest answers, a bit slower' },
  think: { Auto: 'Thinks as long as the question needs', Quick: 'Answers right away', Deep: 'Takes its time and works it through' },
  len: { Short: 'A few lines, straight to the point', Normal: 'As long as the answer needs', Detailed: 'Full answers with the why and the steps' },
  pIn: { Ask: 'Eumae asks before it changes anything', Always: 'Eumae just does it and shows you a Done card', Never: "Eumae won't change things here" },
  pOut: { Ask: 'Always asks first', Never: "Eumae won't do these" },
  pHow: { Card: 'An Approve card in the chat', Text: 'Just say yes in chat' },
};
const DD_OPTS: Record<string, string[]> = {
  model: ['Auto', 'Best'],
  think: ['Auto', 'Quick', 'Deep'],
  len: ['Short', 'Normal', 'Detailed'],
  pIn: ['Ask', 'Always', 'Never'],
  pOut: ['Ask', 'Never'],
  pHow: ['Card', 'Text'],
};
const INI = ['Guide me', 'Team up', 'Take the lead'];
const INI_D = ['Asks first, goes step by step, teaches you', 'Asks what matters, drafts with you', 'Guesses, does it all, follows up and pushes'];
const INI_B = [
  ['Unclear request', "Asks until it's clear", 'Asks the one thing that matters', 'Makes sensible guesses and says what it guessed'],
  ['Teach or do', 'Shows you how, so you learn', 'Does it with you, explains the key bits', 'Just does it'],
  ['Pace', 'One step at a time, waits for you', 'A draft, then you shape it', 'All of it at once'],
  ['Jumping ahead', 'Never goes past what you asked', 'Suggests next steps', 'Does the obvious next steps too'],
  ['Follow-ups', 'Only when you ask', "Checks in when something's due", 'Checks in often and nudges you'],
  ['Push', 'Gentle, no pressure', 'Honest reminders', 'Holds you to it'],
];
/** The mock's built-in personalities, keyed to the turn.role values the
 *  server already knows ('' is Default). */
const PERS: { role: string; ic: string; label: string }[] = [
  { role: '', ic: 'Default', label: 'Default' },
  { role: 'Coach', ic: 'Coach', label: 'Coach' },
  { role: 'Teacher', ic: 'Teacher', label: 'Teacher' },
  { role: 'Sparring partner', ic: 'Sparring', label: 'Sparring partner' },
];
/** The voice slider's three stops, on the app's existing speeds (voices.ts). */
const SPEED_STOPS = [SPEEDS[0].rate, SPEEDS[1].rate, SPEEDS[2].rate];
const SPEED_L = ['Slow', 'Normal', 'Fast'];
const speedStop = (r: number) => (r < 1 ? 0 : r > 1 ? 2 : 1);

/** "Eumae ▾" in the top bar, with its grey status line when non-default. */
export function BrainTitle() {
  const { turn } = useNav();
  const { prefs, chat } = useBrain();
  const menu = useMenu();
  const bits: string[] = [];
  if (turn.model === 'Best') bits.push('Best');
  if (turn.role) bits.push(turn.role);
  if (prefs.ini !== 1) bits.push(INI[prefs.ini]);
  if (thinkOf(turn.thinking) !== 'Auto') bits.push(thinkOf(turn.thinking));
  if (prefs.len !== 'Normal') bits.push(prefs.len);
  /* The card sits just under the title, status line or not (mock: syncTop;
     the app's bar is 2px higher than the mock's, so 56/70 for its 58/72). */
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--brainTop', (bits.length ? 70 : 56) + 'px');
  });
  const lastSub = useRef('');
  if (bits.length) lastSub.current = bits.join(' · ');
  return (
    <button
      className={'ttl' + (chat.temp ? ' temp' : '')}
      id="mnTtl"
      aria-label="How Eumae thinks"
      aria-expanded={menu === 'brain'}
      onClick={(e) => {
        e.stopPropagation();
        openMenu(menu === 'brain' ? null : 'brain');
      }}
    >
      <span className="ttlMain">
        <Svg k="dashed" c="dash" />
        <span>{chat.temp ? 'Temporary' : 'Eumae'}</span>
        <P d={CHEV_D} c="chev" />
      </span>
      <span className={'ttlSub' + (bits.length ? ' on' : '')}>{lastSub.current}</span>
    </button>
  );
}

export default function BrainMenu() {
  const { turn, setTurn, openSettings } = useNav();
  const { prefs, chat, web } = useBrain();
  const menu = useMenu();
  const open = menu === 'brain';
  const cardRef = useRef<HTMLElement>(null);
  const ddRef = useRef<HTMLDivElement>(null);
  const catchRef = useRef<HTMLDivElement>(null);
  const brain = useRef<Card | null>(null);
  const [instOpen, setInstOpen] = useState(false);
  const [dd, setDd] = useState<{ k: string; row: HTMLElement } | null>(null);
  /* The existing voice settings, read when the card opens. */
  const [voice, setVoice] = useState(() => storedVoice().id);
  const [speed, setSpeed] = useState(() => storedSpeed());
  const [lang, setLang] = useState(() => storedVoiceLang().code);
  const [roles, setRoles] = useState(() => getRoles());

  const S: Record<string, string> = {
    model: turn.model === 'Best' ? 'Best' : 'Auto',
    think: thinkOf(turn.thinking),
    len: prefs.len,
    pIn: prefs.pIn,
    pOut: prefs.pOut,
    pHow: prefs.pHow,
  };
  const pick = (k: string, v: string) => {
    if (k === 'model') setTurn({ model: v as 'Auto' | 'Best' });
    else if (k === 'think') setTurn({ thinking: thinkTo(v as Think) });
    else setPrefs({ [k]: v } as Partial<BrainPrefs>);
  };

  /* Room from under the title down to the input bar, so the bar always shows. */
  const fitBrain = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    const top = parseFloat(getComputedStyle(el).top) || 60;
    const f = document.querySelector('.shChat .chatFoot');
    const footTop = f ? f.getBoundingClientRect().top : window.innerHeight - 80;
    document.documentElement.style.setProperty('--brainMax', Math.max(200, footTop - top - 12) + 'px');
  }, []);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const c = new Card(el, {
      dismiss: 'up',
      scroller: '.pg[data-pg=main]',
      close: () => openMenu(null),
      onReset: () => {
        setInstOpen(false);
        const m = c.page('main');
        if (m) m.scrollTop = 0;
      },
    });
    brain.current = c;
    return () => c.destroy();
  }, []);

  const closeDD = useCallback(() => setDd(null), []);

  /* Open and close (mock: setBrain). */
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    const el = cardRef.current;
    const c = brain.current;
    if (!el || !c || open === wasOpen.current) return;
    wasOpen.current = open;
    if (open) {
      window.clearTimeout(c._r);
      c.reset();
      setVoice(storedVoice().id);
      setSpeed(storedSpeed());
      setLang(storedVoiceLang().code);
      setRoles(getRoles());
      fitBrain();
      el.classList.add('open');
    } else {
      closeDD();
      el.classList.remove('open');
      (document.activeElement as HTMLElement | null)?.closest?.('#mnBrain') && (document.activeElement as HTMLElement).blur();
      c._r = window.setTimeout(() => {
        if (!c.isOpen()) c.reset();
      }, 320);
    }
  }, [open, fitBrain, closeDD]);
  useEffect(() => {
    if (!open) return;
    const onResize = () => {
      closeDD();
      fitBrain();
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', fitBrain);
    const ro = new ResizeObserver(fitBrain);
    const f = document.querySelector('.shChat .chatFoot');
    if (f) ro.observe(f);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', fitBrain);
      ro.disconnect();
    };
  }, [open, fitBrain, closeDD]);
  /* The card's top follows the title's status line. */
  useEffect(() => {
    if (open) fitBrain();
  });

  /* ── The anchored dropdown (mock: openDD / closeDD) ── */
  useLayoutEffect(() => {
    const m = ddRef.current;
    const ca = catchRef.current;
    if (!m || !ca) return;
    document.querySelectorAll('#mnBrain .r.dd').forEach((r) => {
      const on = !!dd && dd.row === r;
      r.setAttribute('aria-expanded', String(on));
      if (on) r.classList.add('ddOpen');
    });
    if (!dd) {
      m.classList.remove('on');
      ca.classList.remove('on');
      document.querySelectorAll('#mnBrain .r.dd.ddOpen').forEach((r) => r.classList.remove('ddOpen'));
      return;
    }
    const r = dd.row.getBoundingClientRect();
    const w = m.offsetWidth;
    const mh = m.offsetHeight;
    const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w - 6));
    const vv = window.visualViewport;
    const room = (vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
    let top = r.bottom + 4;
    let up = false;
    if (top + mh > room && r.top - mh - 4 > 8) {
      top = r.top - mh - 4;
      up = true;
    }
    m.style.left = left + 'px';
    m.style.top = top + 'px';
    m.classList.toggle('up', up);
    void m.offsetWidth;
    m.classList.add('on');
    ca.classList.add('on');
  }, [dd]);
  /* Highlight goes on at touch and stays on while the list is open (no
     off-on flicker between press and open); iOS fires pointerleave right
     after a tap, so it only drops if no list opened shortly after release. */
  const ddRow = (k: string, label: string, icon?: string) => ({
    className: 'r dd',
    'data-dd': k,
    'aria-haspopup': 'listbox' as const,
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (dd?.row !== e.currentTarget) e.currentTarget.classList.add('ddOpen');
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (dd?.row !== e.currentTarget) e.currentTarget.classList.remove('ddOpen');
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      const row = e.currentTarget;
      window.setTimeout(() => {
        if (ddRowNow.current !== row) row.classList.remove('ddOpen');
      }, 350);
    },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const row = e.currentTarget;
      if (dd?.row === row) setDd(null);
      else setDd({ k, row });
    },
    children: (
      <>
        {icon ? <Svg k={icon} c="ri" /> : null}
        <span className="rl">
          {label}
          <small>{DESC[k][S[k]]}</small>
        </span>
        <span className="rv">{S[k]}</span>
        <P d={CHEV_D} c="cv" />
      </>
    ),
  });
  const ddRowNow = useRef<HTMLElement | null>(null);
  ddRowNow.current = dd?.row ?? null;
  /* The list keeps its last options while it fades out (the mock leaves its
     innerHTML until the next open). */
  const lastDd = useRef<string | null>(null);
  if (dd) lastDd.current = dd.k;
  const shown = lastDd.current;

  const permV = prefs.pIn === 'Ask' && prefs.pOut === 'Ask' ? 'Ask' : 'Custom';
  const voiceName = VOICES.find((v) => v.id === voice)?.name ?? VOICES[0].name;
  const langL = VOICE_LANGS.find((l) => l.code === lang)?.label ?? VOICE_LANGS[0].label;
  const sStop = speedStop(speed);

  /* Initiative: one value, two dials (card + sub-page) kept in step; on the
     sub-page the card eases its height if a line wraps differently. */
  const setIni = (v: 0 | 1 | 2) => {
    if (v === prefs.ini) return;
    const el = cardRef.current!;
    const c = brain.current!;
    if (c.cur() === 'ini') {
      el.style.height = el.offsetHeight + 'px';
      setPrefs({ ini: v });
      requestAnimationFrame(() => {
        const pg = c.page('ini')!;
        el.style.height = pg.offsetHeight + (el.offsetHeight - el.clientHeight) + 'px';
        window.setTimeout(() => {
          if (c.cur() === 'ini') el.style.height = '';
        }, 320);
      });
    } else setPrefs({ ini: v });
  };
  const iniDial = (
    <>
      <input
        type="range"
        className="rng iniR"
        min={0}
        max={2}
        step={1}
        value={prefs.ini}
        aria-label="Initiative"
        aria-valuetext={INI[prefs.ini]}
        style={{ ['--p' as string]: prefs.ini * 50 + '%' }}
        onChange={(e) => setIni(+e.target.value as 0 | 1 | 2)}
      />
      <div className="iniL">
        {INI.map((t, i) => (
          <button key={t} className={prefs.ini === i ? 'on' : ''} onClick={() => setIni(i as 0 | 1 | 2)}>
            {t}
          </button>
        ))}
      </div>
    </>
  );
  const back = (
    <button className="back" aria-label="Back" onClick={() => brain.current?.back()}>
      <P d={BACK} />
    </button>
  );
  const go = (n: string) => () => brain.current?.go(n);
  const sw = (on: boolean, label: string, flip: () => void, icon: string, sub?: string) => (
    <div className="r" data-tap="" onClick={flip}>
      <Svg k={icon} c="ri" />
      <span className="rl">
        {label}
        {sub ? <small>{sub}</small> : null}
      </span>
      <button
        className="sw"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          flip();
        }}
      />
    </div>
  );

  return createPortal(
    <>
      <section className="mnCard" id="mnBrain" ref={cardRef} aria-label="How Eumae thinks">
        <div className="pg cur" data-pg="main">
          <div className="brows">
            <button className={'r' + (instOpen ? ' on' : '')} id="mnInstRow" aria-expanded={instOpen} onClick={() => setInstOpen((o) => !o)}>
              <Svg k="pen" c="ri" />
              <span className="rl">
                Instructions for this chat
                <small hidden={!chat.inst.trim() || instOpen}>{chat.inst.trim()}</small>
              </span>
              <P d={CHEV_R} c="cv" />
            </button>
            <div className={'instX' + (instOpen ? ' on' : '')}>
              <div>
                <textarea
                  className="field"
                  rows={2}
                  placeholder="e.g. keep it short, Spanish only"
                  autoComplete="off"
                  value={chat.inst}
                  onChange={(e) => setChat({ inst: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="div" />
          <div className="ddRows">
            <button {...ddRow('model', 'Model', 'model')} />
            <button {...ddRow('think', 'Thinking', 'clock')} />
            <button {...ddRow('len', 'Answer length', 'sum')} />
          </div>
          <div className="bs" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <div className="bh" style={{ marginLeft: 18 }}>
              Personality
            </div>
            <div className="pers">
              {PERS.map((p) => (
                <button key={p.label} className={'pt' + (turn.role === p.role ? ' on' : '')} onClick={() => setTurn({ role: p.role })}>
                  <span className="pc">
                    <Svg k={p.ic} />
                    <span className="badge">
                      <Svg k="check" />
                    </span>
                  </span>
                  {p.label}
                </button>
              ))}
              {/* His own roles (roles.ts), after the built-in four. */}
              {roles.map((r) => (
                <button key={'c:' + r.n} className={'pt' + (turn.role === r.n ? ' on' : '')} onClick={() => setTurn({ role: r.n })}>
                  <span className="pc">
                    <Svg k="person" />
                    <span className="badge">
                      <Svg k="check" />
                    </span>
                  </span>
                  {r.n}
                </button>
              ))}
              <button
                className="pt new"
                onClick={() => {
                  openMenu(null);
                  openSettings('personalization');
                }}
              >
                <span className="pc">
                  <Svg k="New" />
                </span>
                New
              </button>
            </div>
          </div>
          <div className="bs">
            <div className="bh">Initiative</div>
            {iniDial}
            <div className="bd">{INI_D[prefs.ini]}</div>
            <button className="r iniGo" onClick={go('ini')}>
              <span className="rl">What changes</span>
              <P d={CHEV_R} c="cv" />
            </button>
          </div>
          <div className="div" style={{ marginTop: 6 }} />
          <div className="brows">
            <button className="r" onClick={go('perm')}>
              <Svg k="shield" c="ri" />
              <span className="rl">Permissions</span>
              <span className="rv">{permV}</span>
              <P d={CHEV_R} c="cv" />
            </button>
            <button className="r" onClick={go('voice')}>
              <Svg k="wave" c="ri" />
              <span className="rl">Voice</span>
              <span className="rv">{voiceName}</span>
              <P d={CHEV_R} c="cv" />
            </button>
            <button className="r" onClick={go('lang')}>
              <Svg k="lang" c="ri" />
              <span className="rl">Language</span>
              <span className="rv">{langL}</span>
              <P d={CHEV_R} c="cv" />
            </button>
            {sw(web, 'Web search', () => setWeb(!web), 'globe', 'Looks things up online when it helps')}
            {sw(prefs.mem, 'Use memory in this chat', () => setPrefs({ mem: !prefs.mem }), 'bulb')}
            {sw(chat.temp, 'Temporary chat', () => setChat({ temp: !chat.temp }), 'dashed', "Won't be saved or remembered")}
          </div>
        </div>

        <div className="pg" data-pg="voice" hidden>
          <div className="ph">
            {back}
            <h3>Voice</h3>
          </div>
          <div className="list">
            {VOICES.map((v) => (
              <button
                key={v.id}
                className={'r vrow' + (voice === v.id ? ' on' : '')}
                onClick={() => {
                  setVoice(v.id);
                  writeStored('voice', v.id);
                }}
              >
                <span className="rl">
                  {v.name}
                  <small>{v.sound}</small>
                </span>
                <Svg k="check" c="ck" />
              </button>
            ))}
          </div>
          <div className="div" />
          <div className="spd">
            <div className="bh" style={{ margin: '10px 0 0 0' }}>
              Speed
            </div>
            <input
              type="range"
              className="rng"
              min={0}
              max={2}
              step={1}
              value={sStop}
              aria-label="Speed"
              style={{ ['--p' as string]: sStop * 50 + '%' }}
              onChange={(e) => {
                const r = SPEED_STOPS[+e.target.value];
                setSpeed(r);
                writeStored('voiceSpeed', r);
              }}
            />
            <div className="spdL">
              {SPEED_L.map((l, i) => (
                <span key={l} className={sStop === i ? 'on' : ''}>
                  {l}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="pg" data-pg="perm" hidden>
          <div className="ph">
            {back}
            <h3>Permissions</h3>
          </div>
          <div className="ddRows">
            <button {...ddRow('pIn', 'Inside Eumae')} />
            <div className="psub" style={{ margin: '2px 12px 10px' }}>
              Tasks, notes, goals, calendar in Eumae, edits and deletes
            </div>
            <button {...ddRow('pOut', 'Outside Eumae')} />
            <div className="psub" style={{ margin: '2px 12px 10px' }}>
              Email and messages, Google Calendar, sharing, spending
            </div>
            <button {...ddRow('pHow', 'How Eumae asks')} />
          </div>
          <div className="bsm pfn">Emptying Trash, deleting forever and deleting your account always ask. These apply everywhere, same as Settings → Permissions.</div>
        </div>

        <div className="pg" data-pg="ini" hidden>
          <div className="ph">
            {back}
            <h3>Initiative</h3>
          </div>
          <div className="bs" style={{ paddingTop: 2 }}>
            {iniDial}
          </div>
          <div className="iniList">
            {INI_B.map((b) => (
              <div className="iniB" key={b[0]}>
                <div className="iniK">{b[0]}</div>
                <div className="iniV">{b[prefs.ini + 1]}</div>
              </div>
            ))}
          </div>
          <div className="bsm pfn">Permissions still sets the limits. Take the lead only does what Permissions allows without asking.</div>
        </div>

        <div className="pg" data-pg="lang" hidden>
          <div className="ph">
            {back}
            <h3>Language</h3>
          </div>
          <div className="list">
            {VOICE_LANGS.map((l) => (
              <button
                key={l.code}
                className={'r vrow' + (lang === l.code ? ' on' : '')}
                onClick={() => {
                  setLang(l.code);
                  writeStored('voiceLang', l.code);
                }}
              >
                <span className="rl">{l.label}</span>
                <Svg k="check" c="ck" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <div
        className="mnDdCatch"
        ref={catchRef}
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          closeDD();
        }}
      />
      <div className="mnDd" ref={ddRef} role="listbox">
        {shown
          ? DD_OPTS[shown].map((v) => (
              <button
                key={v}
                className={'ddO' + (S[shown] === v ? ' on' : '')}
                role="option"
                aria-selected={S[shown] === v}
                onClick={() => {
                  pick(shown, v);
                  closeDD();
                }}
              >
                <span className="rl">
                  {v}
                  <small>{DESC[shown][v]}</small>
                </span>
                <Svg k="check" c="ck" />
              </button>
            ))
          : null}
      </div>
    </>,
    document.body,
  );
}
