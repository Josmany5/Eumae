import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { useNav } from '../../nav';
import { armVisibility, stopListening, toggleMic, type VoiceTyping } from '../../voice';
import { openMenu, useMenu } from '../../menus';
import PlusMenu from './menus/PlusMenu';

interface ComposerProps {
  /** `byVoice` is true when the mic sent this rather than the keyboard — the
   *  mockup carries the same flag on to reading the reply aloud (1857, 1902). */
  onSend: (text: string, byVoice?: boolean) => void;
  /** Is a reply in flight? The mic asks before sending, because the mockup's own
   *  mic waits for the answer instead of talking over it (1757). Defaults to
   *  "no", which is what a composer with nothing behind it can honestly say. */
  busy?: () => boolean;
  placeholder?: string;
  /** A reply is arriving: send shows as Stop, and a tap on it calls onStop. */
  generating?: boolean;
  onStop?: () => void;
}

/** The mockup's composer, whole.
 *
 *  `#composer` (line 391) is the chip row plus `.in`: a single flex row at 28px
 *  radius holding `+`, the field, the mic and send, every control a 40px `.cb`
 *  circle. Two more of its parts are injected at runtime and are just as much
 *  the mockup as the markup is — the paperclip it puts before the mic (line
 *  1799, `accept="image/*,.pdf"`) and the rewrite of `+` from the drawer to the
 *  "Add to this chat" menu (line 1273). Both are here as themselves.
 *
 *  `ctx` used to sit between the paperclip and the mic. The mockup's row has no
 *  context button — it has no panel at all — so it is gone and the row is `+`,
 *  field, paperclip, mic, send. The panel did not lose its door: the rail header
 *  and the phone header still open it (nav.ts).
 *
 *  The doors that remain do different jobs, which is what went wrong the first
 *  time round: `+` sets the chat up and never attaches anything, and the
 *  paperclip brings a photo or PDF into this message. */
export default function Composer({ onSend, busy, placeholder = 'Ask Eumae', generating = false, onStop }: ComposerProps) {
  const { notify, refs, detach, openAdd } = useNav();
  const menu = useMenu();
  const [text, setTextState] = useState('');
  const [micOn, setMicOn] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /* Hold-to-swell: while the finger is down the bar stays enlarged; on release
     it eases back. A one-shot keyframe always snaps back on its own timer,
     which is why the old pop never "stayed". Now pointer-down adds `.held`
     (scale 1.04 over 140ms, Gemini's press; Dec 28) and pointer-up/leave/cancel/blur removes it —
     the CSS transition does the swelling both ways, so holding holds and
     releasing releases. Bar only (chips untouched), field only (buttons/chips
     never trigger it). Reduce-motion never adds the class. */
  const hold = () => {
    const el = barRef.current;
    if (!el) return;
    /* Never from a swipe (Dec 27): a menu or rail slide is moving the shell. */
    if (document.documentElement.classList.contains('shMoving')) return;
    try {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      if (document.documentElement.dataset.motion === 'reduce') return;
    } catch {
      /* Prefs unreadable — swell anyway. */
    }
    el.classList.add('held');
  };
  const release = () => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    holdTimer.current = 0;
    holdAt.current = null;
    barRef.current?.classList.remove('held');
  };
  /* A press swells only once it is clearly a press: after a beat, and only if
     the finger hasn't started travelling (a swipe that begins on the field
     must not swell the bar first). Focus (a tap, the keyboard) swells at once. */
  const holdTimer = useRef(0);
  const holdAt = useRef<{ x: number; y: number } | null>(null);
  const pressDown = (e: React.PointerEvent) => {
    holdAt.current = { x: e.clientX, y: e.clientY };
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = 0;
      if (holdAt.current) hold();
    }, 110);
  };
  const pressMove = (e: React.PointerEvent) => {
    const at = holdAt.current;
    if (at && Math.abs(e.clientX - at.x) + Math.abs(e.clientY - at.y) > 6) release();
  };
  /* The field, and the one value every writer writes. The mic writes through
     `setText` and this send reads the same ref, so there is exactly one place
     the text lives — the mockup's `#cin.value` (1758), kept as a ref rather
     than the node. */
  const field = useRef('');

  const setText = (value: string) => {
    field.current = value;
    setTextState(value);
  };

  /** Grow the field to its content — the same rule the typing below applies,
   *  and needed here too, because the mic writes without a keystroke.
   *
   *  Fitted on the next frame rather than inside the handler that asked: the
   *  handler runs before React has put the new value in the node, so measuring
   *  there measures the *previous* text and the field ends up one step behind
   *  what it holds — a dictation several sentences long stays one sentence tall.
   *  Deferring is also what keeps the mockup's own rule exact — it sets `.value`
   *  and resizes in the same breath (1841), which in a DOM that already holds the
   *  text is what "measure after the write" means. */
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    });
  };

  const send = (byVoice = false) => {
    /* Read off the field, not off the state variable — and this is the whole
       reason `field` exists. `send` is handed to `voice.ts` inside the `VoiceTyping`
       the mic builds (below, and voice.ts:394), and that module holds the object
       for the entire dictation: every later render makes a *new* `send`, and none
       of them can reach the one the mic is holding. So a `send` that closed over
       `text` would still be reading the field as it was when the mic was switched
       on — empty, on a cold mic — and the half-second-quiet send would return
       early without a word, for ever. `field.current` is written on every change
       from either side (typing, `/`, the mic, this function), so it is one value
       with one writer, and it is the same reading the mockup takes straight off
       `#cin.value` at both ends (1758, 1854). */
    const value = field.current.trim();
    /* Text or attachments — a message can be files alone. */
    if (!value && refs.length === 0) return false;
    onSend(value, byVoice);
    setText('');
    if (ref.current) ref.current.style.height = 'auto';
    /* The keyboard goes down once a typed message is sent, like Gemini,
       ChatGPT, Claude and Grok, so the reply gets the whole screen (his call,
       Dec 28 4:24 PM). An empty tap still does nothing and keeps it up. */
    if (!byVoice) ref.current?.blur();
    return true;
  };

  /* The mic's tap (mockup `micTap`, 1786). This button used to be the mockup's
     own stub — `onclick="toast('Voice mode')"` on line 391 — and `inject()`
     (1833) is the thing that swaps that handler for this one. So the stub's
     toast text is gone and the markup's own `aria-label="Mic"` stays. */
  const micTap = () => {
    const voice: VoiceTyping = {
      write: (value) => {
        setText(value);
        fit();
      },
      send: (byVoice) => send(byVoice),
      /* Answered by the screen that owns the thread: while a reply is streaming
         the mic waits rather than sending into it (1757), which is the one part
         of the mockup's behaviour that needs something the mic cannot see. A
         composer without a `busy` says no, which is all it can know. */
      busy: () => busy?.() ?? false,
      lit: setMicOn,
      say: notify,
    };
    toggleMic(voice);
  };

  /* Taps on the bar's buttons, kept from closing the keyboard (his report,
     Dec 28: send often just dropped the keyboard and sent nothing). On iOS a
     tap on a button blurs the field at the end of the tap; the keyboard drops,
     the bar jumps, and the click lands on whatever is under the finger now.
     So the bar takes the touch itself: touchstart is cancelled (no blur, no
     synthetic click) and the button the finger went down on is pressed on
     touchend, if the finger didn't travel. Send and the mic keep the field
     focused through the tap (send then lets it go once the message is out); + and the
     paperclip open something over the chat, so they let the field go first.
     A mouse keeps focus the same way (mousedown below); the keyboard and
     assistive tech still reach every button through its plain click. */
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    let down: { btn: HTMLButtonElement; x: number; y: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const btn = (e.target as Element | null)?.closest?.('button[data-press]') as HTMLButtonElement | null;
      if (!btn || !bar.contains(btn) || e.touches.length > 1) return;
      e.preventDefault();
      const t = e.changedTouches[0];
      down = { btn, x: t.clientX, y: t.clientY };
      btn.classList.add('pressing');
    };
    const onMove = (e: TouchEvent) => {
      if (!down) return;
      const t = e.changedTouches[0];
      if (Math.abs(t.clientX - down.x) + Math.abs(t.clientY - down.y) > 12) {
        down.btn.classList.remove('pressing');
        down = null;
      }
    };
    const onEnd = (e: TouchEvent) => {
      const d = down;
      down = null;
      if (!d) return;
      d.btn.classList.remove('pressing');
      if (e.type === 'touchcancel') return;
      e.preventDefault();
      if (d.btn.dataset.press === 'blur') ref.current?.blur();
      d.btn.click();
    };
    bar.addEventListener('touchstart', onStart, { passive: false });
    bar.addEventListener('touchmove', onMove, { passive: true });
    bar.addEventListener('touchend', onEnd, { passive: false });
    bar.addEventListener('touchcancel', onEnd);

    return () => {
      bar.removeEventListener('touchstart', onStart);
      bar.removeEventListener('touchmove', onMove);
      bar.removeEventListener('touchend', onEnd);
      bar.removeEventListener('touchcancel', onEnd);
    };
  }, []);
  /** A mouse press that must not take focus off the field. */
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  /* Losing the composer is losing the mic's only reason to be listening. */
  useEffect(() => {
    armVisibility();
    return stopListening;
  }, []);

  const btn: 'voice' | 'stop' | 'send' = micOn ? 'voice' : generating ? 'stop' : text.trim() || refs.length ? 'send' : 'voice';

  return (
    <div className="cmpWrap">
      {/* No mode chip above the bar any more (his ask, Dec 28): the chat
          screen stays clean, and the mode lives in the + menu's Mode row,
          which shows what is live. */}
      {/* Attached files, visible until sent or removed — the frontier pattern:
          what you're about to send sits where you're composing, not hidden in
          a panel. Thumbnails for images, icons for the rest, × to detach. */}
      {refs.length > 0 && (
        <div className="attachStrip" aria-label="Attached files">
          {refs.map((r) => (
            <div key={r.label} className="attachChip">
              {r.icon === 'img' && r.url ? (
                /* Images show as the picture itself — no filename clutter. The
                   × floats over the corner, the way every clean attach UI does. */
                <>
                  <img className="attachImg" src={r.url} alt={r.label} />
                  <button
                    className="attachImgX"
                    onClick={() => detach(r.label)}
                    aria-label={`Remove ${r.label}`}
                  >
                    <Icon name="x" />
                  </button>
                </>
              ) : (
                <>
                  <Icon name={r.icon} />
                  <span className="attachName">{r.label}</span>
                  <button
                    className="attachX"
                    onClick={() => detach(r.label)}
                    aria-label={`Remove ${r.label}`}
                  >
                    <Icon name="x" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <div className={'cmp' + (text.trim() || refs.length ? ' ready' : '') + (micOn ? ' listening' : '')} ref={barRef}>
        {/* + opens the + menu (Dec 28, his approved mock): Camera, Photos,
            Files, then Library, Connectors and Skills. No circle; a bigger
            glyph. It keeps the keyboard up (his report, Dec 28). */}
        <button
          className="cmpIcon cmpPlus"
          data-press="keep"
          onMouseDown={keepFocus}
          onClick={(e) => {
            e.stopPropagation();
            openMenu(menu === 'plus' ? null : 'plus');
          }}
          aria-label="Add to this message"
          aria-expanded={menu === 'plus'}
          title="Add to this message"
        >
          <Icon name="pls" />
        </button>

        <textarea
          ref={ref}
          className="cmpIn"
          id="composer-input"
          name="composer"
          rows={1}
          value={text}
          placeholder={placeholder}
          onFocus={hold}
          onPointerDown={pressDown}
          onPointerMove={pressMove}
          onPointerUp={release}
          onPointerLeave={release}
          onPointerCancel={release}
          onBlur={release}
          onChange={(e) => {
            const value = e.target.value;
            /* "/" in an empty box opens the Eumae ▾ menu. */
            if (value === '/' && !field.current) {
              setText('');
              openAdd();
              return;
            }
            setText(value);
            const el = e.currentTarget;
            el.style.height = 'auto';
            el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />

        {/* Not `disabled`: a disabled button swallows nothing, so a tap on it
            fell through and closed the keyboard. Empty, it looks off (grey)
            and does nothing; the bar still holds the touch. */}
        {/* While a reply is arriving this is Stop (Dec 28): a square, crossfaded
            in 160ms; a tap aborts the request and keeps the words so far. */}
        {/* One button on the right (his call, Dec 28, like ChatGPT): empty, it
            starts voice mode; with text it sends; while a reply arrives it is
            Stop. While voice mode is on it stays the lit voice button, and a
            tap ends voice mode. */}
        <button
          className={`cmpSend${btn === 'stop' ? ' busy' : ''}${btn === 'voice' ? ' voice' : ''}${micOn ? ' on' : ''}`}
          data-press="keep"
          onMouseDown={keepFocus}
          onClick={() => (btn === 'voice' ? micTap() : btn === 'stop' ? onStop?.() : send())}
          aria-label={btn === 'voice' ? (micOn ? 'End voice mode' : 'Voice mode') : btn === 'stop' ? 'Stop' : 'Send'}
          title={btn === 'voice' ? (micOn ? 'End voice mode' : 'Voice mode') : btn === 'stop' ? 'Stop' : undefined}
        >
          <span className="ico arrow" aria-hidden="true">
            <Icon name="up" />
          </span>
          <span className="ico wave" aria-hidden="true">
            <Icon name="wave" />
          </span>
          <span className="ico stop" aria-hidden="true">
            <i />
          </span>
        </button>
      </div>

      <PlusMenu />
      {/* The month's AI usage, one slim line under the box. Percentage only. */}
    </div>
  );
}
