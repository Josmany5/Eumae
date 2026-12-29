import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNav, type Thinking } from '../../../nav';
import { iniZone, openMenu, setChat, setPrefs, setWeb, useBrain, useMenu, writeStored, type BrainPrefs } from '../../../menus';
import { getRoles } from '../../../roles';
import { VOICES, SPEED_MAX, SPEED_MIN, cleanSpeed, storedSpeed, storedVoice } from '../../../voices';
import { VOICE_LANGS, storedVoiceLang } from '../../../voiceLang';
import { Card } from './card';
import { tintStatus } from './statusTint';
import { reducedMotion } from '../drag';
import { Spring, SPRING_CARD_CLOSE, SPRING_CARD_OPEN, project } from '../spring';
import { BACK, CHEV_D, CHEV_R, P, Svg } from './icons';

/* MENU 2: "Eumae ▾" — how Eumae thinks in this chat (approved mock,
 * public/mock-menus.html at 006af64, "MENU 2: the brain"). The title sits in
 * the top bar; the card slides down from under it.
 *
 * Motion (his ask, Dec 29: "closer to the slide of the left menu"): the card
 * moves the way the chat card does when the ☰ menu opens and closes — on the
 * shell's spring (spring.ts), opening on SPRING_CARD_OPEN and closing on
 * SPRING_CARD_CLOSE, the same two springs App.tsx's runMenu uses — as a plain
 * vertical slide: from fully above its resting place, hidden behind the top
 * bar (opaque and above the card while it is out, menus.css), down to rest;
 * closing slides it back up the same way. No scale, no fade: the card is
 * opaque throughout. The dim behind follows the card's progress frame by
 * frame, on open and close alike. The ▾ flips vertically, never turns. A swipe up follows the finger 1:1 and on release
 * goes to whichever end it would coast to (position + speed × 0.2s past half
 * the travel), from where the finger left it and at its speed — the left
 * menu's panelDrag rule. Like the chat card it is clamped at both ends, so it
 * never overshoots.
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
/** How far past its bottom edge the card's shadow reaches (0 36px 36px -30px, menus.css): the
 *  slide's hidden position clears it, so nothing shows under the bar. */
const SHADOW_REACH = 72;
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
/** The voice slider is continuous over SPEED_MIN–SPEED_MAX (voices.ts). Slow ·
 *  Normal · Fast are guide labels under it: Slow at the left end, Normal where
 *  1× sits on the track, Fast at the right end. The label that reads bold
 *  follows the old rule (under 1× Slow, over 1× Fast), with a small margin so
 *  1.00× ± a hair still says Normal. */
const SPEED_L = ['Slow', 'Normal', 'Fast'];
const speedZone = (r: number) => (r < 0.975 ? 0 : r > 1.025 ? 2 : 1);
const speedPct = (r: number) => ((r - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)) * 100;
/** Where the thumb's centre is at a value p (0–1): the native thumb (26px)
 *  travels from 13px to width−13px, so a label lines up with it there. */
const thumbAt = (p: number) => `calc(13px + (100% - 26px) * ${p})`;

/** "Eumae ▾" in the top bar, with its grey status line when non-default. */
export function BrainTitle() {
  const { turn } = useNav();
  const { prefs, chat } = useBrain();
  const menu = useMenu();
  const bits: string[] = [];
  if (turn.model === 'Best') bits.push('Best');
  if (turn.role) bits.push(turn.role);
  if (prefs.initiative !== 50) bits.push(`Initiative ${prefs.initiative}%`);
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
  const [slide] = useState(() => new Spring());
  const [instOpen, setInstOpen] = useState(false);
  const [dd, setDd] = useState<{ k: string; row: HTMLElement } | null>(null);
  /* The existing voice settings, read when the card opens. */
  const [voice, setVoice] = useState(() => storedVoice().id);
  const [speed, setSpeed] = useState(() => storedSpeed());
  /* The finger's exact positions (step="any"), so the thumb follows it 1:1
     while the stored value is rounded (speed to 0.05, initiative to whole %).
     Used only while it still rounds to the stored value; anything that sets
     the value another way (a label tap, the card reopening) wins. */
  const [speedRaw, setSpeedRaw] = useState<number | null>(null);
  const [iniRaw, setIniRaw] = useState<number | null>(null);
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

  /* ── The slide ── `d` is how far the card sits above its resting place, in
     px: 0 at rest under the title, travel() fully hidden (its height plus its
     shadow's reach, so not even the shadow shows under the bar). */
  const travel = () => (cardRef.current?.offsetHeight ?? 0) + SHADOW_REACH;
  const scrimEl = () => document.querySelector<HTMLElement>('.mnScrim');
  const chevEl = () => document.querySelector<SVGElement>('#mnTtl .chev');
  /* The top bar's dim layer (menus.css .shTop::after) follows the scrim. */
  const topEl = () => document.querySelector<HTMLElement>('.shChat > .shTop');
  const dimTop = (o: string | null) => {
    const t = topEl();
    if (!t) return;
    if (o == null) {
      t.style.removeProperty('--hdDim');
      t.style.removeProperty('--hdDimT');
    } else {
      t.style.setProperty('--hdDimT', 'none');
      t.style.setProperty('--hdDim', o);
    }
  };
  const drawSlide = (d: number) => {
    const el = cardRef.current;
    if (!el) return;
    const h = travel();
    const q = Math.min(h, Math.max(0, d));
    el.style.visibility = 'visible';
    el.style.transform = q ? `translate3d(0,${(-q).toFixed(2)}px,0)` : 'none';
    /* No clip: the opaque top bar sits over it (menus.css), so it comes out
       from behind the bar with no cut line. */
    /* ▾ → ▴ with the card: a vertical flip at its progress, never a turn. */
    const ch = chevEl();
    if (ch) {
      ch.style.transition = 'none';
      ch.style.transform = `scaleY(${h ? (1 - 2 * (1 - q / h)).toFixed(3) : '-1'})`;
    }
    const sc = scrimEl();
    /* The + card took the dim over (it opened as this one left): hands off. */
    if (sc && document.documentElement.classList.contains('mnPlusOpen')) {
      sc.style.transition = '';
      sc.style.opacity = '';
      dimTop(null);
      tintStatus(null);
    } else if (sc) {
      const o = h ? (1 - q / h).toFixed(3) : '1';
      sc.style.transition = 'none';
      sc.style.opacity = o;
      dimTop(o);
      /* The status-bar strip above the web view, same shade (statusTint.ts). */
      tintStatus(+o);
    }
  };
  const clearSlide = () => {
    const el = cardRef.current;
    if (el) {
      el.style.visibility = '';
      el.style.transform = '';
    }
    const sc = scrimEl();
    if (sc) {
      sc.style.transition = '';
      sc.style.opacity = '';
    }
    const ch = chevEl();
    if (ch) {
      ch.style.transition = '';
      ch.style.transform = '';
    }
    dimTop(null);
    document.documentElement.classList.remove('mnBrainClosing');
    /* At rest: full dim on the status strip while open, back as it was shut. */
    const r = document.documentElement.classList;
    tintStatus(r.contains('mnBrainOpen') && !r.contains('mnPlusOpen') ? 1 : null);
  };
  /** Spring the card open (to 0) or shut (to travel()) from `from` at `v` px/s (+ toward shut). */
  const runSlide = (toOpen: boolean, from: number, v: number) => {
    const c = brain.current;
    if (reducedMotion()) {
      slide.stop();
      clearSlide();
      if (!toOpen) c?.reset();
      return;
    }
    if (!toOpen) document.documentElement.classList.add('mnBrainClosing');
    else document.documentElement.classList.remove('mnBrainClosing');
    /* The spring runs over the travel as measured now; each frame is drawn
       against the travel as it is then (the card's height can still be
       settling as it opens), so the hidden end is always fully hidden. */
    const h0 = Math.max(1, travel());
    slide.start(from, toOpen ? 0 : h0, v, toOpen ? SPRING_CARD_OPEN : SPRING_CARD_CLOSE, {
      still: true,
      frame: (d) => drawSlide((d / h0) * travel()),
      rest: () => {
        clearSlide();
        if (!toOpen && c && !c.isOpen()) c.reset();
      },
    });
  };
  /** A swipe already started the closing spring: the open/close effect skips it. */
  const swiped = useRef(false);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const c = new Card(el, {
      dismiss: 'up',
      scroller: '.pg[data-pg=main]',
      close: () => openMenu(null),
      follow: {
        grab: () => (slide.running ? slide.stop() : 0),
        move: (d) => {
          const h = travel();
          drawSlide(Math.min(h, d));
        },
        release: (d, v) => {
          const h = travel();
          const shut = project(Math.min(h, d), v) > h / 2;
          if (shut) {
            swiped.current = true;
            runSlide(false, Math.min(h, d), v);
            openMenu(null);
          } else runSlide(true, Math.min(h, d), v);
        },
      },
      onReset: () => {
        setInstOpen(false);
        const m = c.page('main');
        if (m) m.scrollTop = 0;
      },
    });
    brain.current = c;
    return () => {
      c.destroy();
      tintStatus(null);
    };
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
      swiped.current = false;
      const from = slide.running ? slide.value : null;
      c.reset();
      setVoice(storedVoice().id);
      setSpeed(storedSpeed());
      setLang(storedVoiceLang().code);
      setRoles(getRoles());
      fitBrain();
      el.classList.add('open');
      runSlide(true, from ?? travel(), from == null ? 0 : slide.velocity);
    } else {
      closeDD();
      el.classList.remove('open');
      (document.activeElement as HTMLElement | null)?.closest?.('#mnBrain') && (document.activeElement as HTMLElement).blur();
      if (swiped.current) swiped.current = false;
      else runSlide(false, slide.running ? slide.value : 0, slide.running ? slide.velocity : 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fitBrain, closeDD]);
  useEffect(() => {
    if (!open) return;
    const onResize = () => {
      closeDD();
      fitBrain();
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', fitBrain);
    /* A tap on the dimmed top bar's empty space closes, like a tap outside
       (its buttons and the title keep their own taps). */
    const top = topEl();
    const onTopTap = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || e.target.closest('button')) return;
      openMenu(null);
    };
    top?.addEventListener('click', onTopTap);
    const ro = new ResizeObserver(fitBrain);
    const f = document.querySelector('.shChat .chatFoot');
    if (f) ro.observe(f);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', fitBrain);
      top?.removeEventListener('click', onTopTap);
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
  const sZone = speedZone(speed);
  const speedV = speedRaw != null && cleanSpeed(speedRaw) === speed ? speedRaw : speed;
  const ini = prefs.initiative;
  const iZone = iniZone(ini);
  const iniV = iniRaw != null && Math.round(iniRaw) === ini ? iniRaw : ini;

  /* Initiative: one value (0–100), two dials (card + sub-page) kept in step.
     The texts follow the nearest zone; on the sub-page the card eases its
     height only when the zone changes (that is when a line can wrap
     differently) — mid-zone drags just move the number. */
  const setIni = (raw: number) => {
    const v = Math.min(100, Math.max(0, Math.round(raw)));
    setIniRaw(raw);
    if (v === ini) return;
    const el = cardRef.current!;
    const c = brain.current!;
    if (c.cur() === 'ini' && iniZone(v) !== iZone) {
      el.style.height = el.offsetHeight + 'px';
      setPrefs({ initiative: v });
      requestAnimationFrame(() => {
        const pg = c.page('ini')!;
        el.style.height = pg.offsetHeight + (el.offsetHeight - el.clientHeight) + 'px';
        window.setTimeout(() => {
          if (c.cur() === 'ini') el.style.height = '';
        }, 320);
      });
    } else setPrefs({ initiative: v });
  };
  const iniDial = (
    <>
      <input
        type="range"
        className="rng iniR"
        min={0}
        max={100}
        step="any"
        value={iniV}
        aria-label="Initiative"
        aria-valuetext={`${ini}% · ${INI[iZone]}`}
        style={{ ['--p' as string]: iniV + '%' }}
        onChange={(e) => setIni(+e.target.value)}
      />
      <div className="iniL">
        {INI.map((t, i) => (
          <button key={t} className={iZone === i ? 'on' : ''} onClick={() => setIni(i * 50)}>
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
            <div className="bh">
              Initiative <span className="bhV">{ini}%</span>
            </div>
            {iniDial}
            <div className="bd">{INI_D[iZone]}</div>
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
              Speed <span className="bhV">{speed.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              className="rng"
              min={SPEED_MIN}
              max={SPEED_MAX}
              step="any"
              value={speedV}
              aria-label="Speed"
              aria-valuetext={speed.toFixed(2) + '×'}
              style={{ ['--p' as string]: speedPct(speedV) + '%' }}
              onChange={(e) => {
                const raw = +e.target.value;
                const r = cleanSpeed(raw);
                setSpeedRaw(raw);
                if (r !== speed) {
                  setSpeed(r);
                  writeStored('voiceSpeed', r);
                }
              }}
            />
            <div className="spdL">
              {SPEED_L.map((l, i) => (
                <span
                  key={l}
                  className={sZone === i ? 'on' : ''}
                  style={i === 1 ? { left: thumbAt(speedPct(1) / 100) } : undefined}
                >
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
            <h3>
              Initiative <span className="bhV">{ini}%</span>
            </h3>
          </div>
          <div className="bs" style={{ paddingTop: 2 }}>
            {iniDial}
          </div>
          <div className="iniList">
            {INI_B.map((b) => (
              <div className="iniB" key={b[0]}>
                <div className="iniK">{b[0]}</div>
                <div className="iniV">{b[iZone + 1]}</div>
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
