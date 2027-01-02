import { accessToken } from './auth';

/* The mic on Auto (Jan 1, his yes).
 *
 * The phone's own listener (webkitSpeechRecognition) has to be told one
 * language before it starts, so it can't follow someone switching between
 * English, Italian and Chinese. On Auto the mic records instead: it listens for
 * a stretch of speech, cuts it at the next short pause, and sends the audio to
 * the server (api/ai.ts, action 'transcribe'), where Gemini writes down what
 * was said in whatever languages were spoken. The words come back in order and
 * reach voice.ts through the same onresult / onend / onerror shape the phone's
 * listener uses, so the session, the 800ms send and the reading all work the
 * same way. Words show in bursts, one per stretch of speech, not letter by
 * letter. */

interface ResultEvent {
  resultIndex: number;
  results: { isFinal: boolean; 0: { transcript: string }; length: number }[];
}

/** A stretch of speech ends after this much quiet. */
const PAUSE_MS = 550;
/** Shorter than this is a cough or a click, not words. */
const MIN_SPEECH_MS = 250;
/** A long speech is cut here anyway, so words keep coming. */
const MAX_STRETCH_MS = 12000;
/** How often the level is read. */
const TICK_MS = 50;

export function serverMicSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

function pickMime(): string {
  const MR = (window as unknown as { MediaRecorder: typeof MediaRecorder }).MediaRecorder;
  for (const m of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    try {
      if (MR.isTypeSupported(m)) return m;
    } catch {
      /* Older Safari throws for an unknown type. */
    }
  }
  return '';
}

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const STEP = 0x8000;
  for (let i = 0; i < buf.length; i += STEP) bin += String.fromCharCode(...buf.subarray(i, i + STEP));
  return btoa(bin);
}

async function transcribe(blob: Blob, mime: string): Promise<string> {
  const token = await accessToken().catch(() => null);
  const response = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action: 'transcribe', data: { audio: await toBase64(blob), mimeType: mime || blob.type } }),
  });
  if (!response.ok) throw new Error(String(response.status));
  const body = (await response.json()) as { text?: string };
  return (body.text || '').trim();
}

/** Stands in for the phone's listener, with the parts of its shape voice.ts uses. */
export class ServerRecognizer {
  lang = '';
  continuous = true;
  interimResults = false;
  onresult: ((event: ResultEvent) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  /** True while nothing should be sent (Eumae thinking or speaking): the mic
   *  stays open, but what it hears isn't paid for or used. */
  muted: () => boolean = () => false;
  /** The app's one sound context, unlocked by the mic tap (voice.ts). A fresh
   *  context made later, outside a tap, stays asleep on iOS and hears nothing:
   *  that was the dead mic after the first reply (Jan 1). */
  audioContext: () => AudioContext | null = () => null;

  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mime = '';
  private tick: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private ended = false;
  /** Transcriptions are sent in parallel and delivered in order. */
  private order: Promise<void> = Promise.resolve();
  private speaking = false;
  private speechMs = 0;
  private quietSince = 0;
  private stretchStart = 0;
  private floor = 0.01;

  start(): void {
    void this.open();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* Already stopped. */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    /* The shared context stays; only this mic's line into it is cut. */
    try {
      this.source?.disconnect();
    } catch {
      /* Already gone. */
    }
    this.source = null;
    /* The phone's listener ends on its own time after stop(); so does this. */
    setTimeout(() => this.finish(), 0);
  }

  abort(): void {
    this.stop();
  }

  private finish(): void {
    if (this.ended) return;
    this.ended = true;
    this.onend?.();
  }

  private fail(error: string): void {
    this.onerror?.({ error });
    this.stop();
  }

  private async open(): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      this.fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : 'audio-capture');
      return;
    }
    if (this.stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    this.mime = pickMime();
    const ctx = this.audioContext();
    if (!ctx) {
      this.fail('audio-capture');
      return;
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    this.source = ctx.createMediaStreamSource(stream);
    this.source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    this.newRecorder();
    this.tick = setInterval(() => {
      if (this.stopped) return;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      this.level(Math.sqrt(sum / data.length));
    }, TICK_MS);
  }

  private newRecorder(): void {
    if (!this.stream || this.stopped) return;
    const rec = this.mime ? new MediaRecorder(this.stream, { mimeType: this.mime }) : new MediaRecorder(this.stream);
    this.recorder = rec;
    this.chunks = [];
    const chunks = this.chunks;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    rec.start();
    this.stretchStart = Date.now();
  }

  /** The level, every tick: speech starts a stretch, a pause ends it. */
  private level(rms: number): void {
    const now = Date.now();
    /* The room's own hum, learned while nobody speaks. */
    if (!this.speaking) this.floor = this.floor * 0.95 + rms * 0.05;
    /* Loud enough to be you, close to the phone: above the room's hum, but the
       bar never rises past a normal speaking voice (a noisy room once lifted it
       so high that nothing close up counted, Jan 1) and never drops to where
       talk across the room counts. */
    const loud = rms > Math.min(0.05, Math.max(0.025, this.floor * 2.5));
    if (loud) {
      this.speaking = true;
      this.quietSince = 0;
      this.speechMs += TICK_MS;
    } else if (this.speaking) {
      if (!this.quietSince) this.quietSince = now;
      if (now - this.quietSince >= PAUSE_MS) this.cut(true);
    }
    if (this.speaking && now - this.stretchStart >= MAX_STRETCH_MS) this.cut(true);
    /* Quiet with no speech: start the recording over now and then, so the next
       stretch doesn't carry a long silence with it. */
    if (!this.speaking && now - this.stretchStart > 4000) this.cut(false);
  }

  /** End this recording and start the next; send it if it held speech. */
  private cut(send: boolean): void {
    const rec = this.recorder;
    if (!rec) return;
    const heard = send && this.speechMs >= MIN_SPEECH_MS && !this.muted();
    this.speaking = false;
    this.quietSince = 0;
    this.speechMs = 0;
    const chunks = this.chunks;
    const mime = this.mime;
    let got: () => void = () => {};
    const done = new Promise<void>((r) => (got = r));
    rec.onstop = () => got();
    try {
      rec.stop();
    } catch {
      got();
    }
    this.newRecorder();
    if (!heard) return;
    const text = done.then(() => transcribe(new Blob(chunks, { type: mime || chunks[0]?.type || 'audio/mp4' }), mime));
    this.order = this.order.then(async () => {
      let words = '';
      try {
        words = await text;
      } catch {
        this.onerror?.({ error: 'network' });
        return;
      }
      if (!words || this.stopped) return;
      this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: words + ' ' }, length: 1 }] });
    });
  }
}
