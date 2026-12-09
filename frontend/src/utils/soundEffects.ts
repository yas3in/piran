type SoundKind = 'move' | 'capture' | 'castle' | 'check' | 'checkmate';

const SOUND_PATHS: Record<SoundKind, string> = {
  move: '/sounds/move.wav',
  capture: '/sounds/capture.wav',
  castle: '/sounds/castle.wav',
  check: '/sounds/check.wav',
  checkmate: '/sounds/checkmate.wav',
};

let audioCtx: AudioContext | null = null;
const decodedCache = new Map<SoundKind, AudioBuffer>();
const loadingPromises = new Map<SoundKind, Promise<void>>();
const htmlFallbackCache = new Map<SoundKind, HTMLAudioElement>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

async function ensureSoundLoaded(kind: SoundKind): Promise<void> {
  if (decodedCache.has(kind)) return;
  const existing = loadingPromises.get(kind);
  if (existing) return existing;

  const ctx = getAudioContext();
  if (!ctx) return;

  const promise = (async () => {
    try {
      const response = await fetch(SOUND_PATHS[kind]);
      if (!response.ok) return;
      const arrayBuf = await response.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      decodedCache.set(kind, audioBuf);
    } catch {
      // ignore decode failures cleanly
    }
  })();

  loadingPromises.set(kind, promise);
  return promise;
}

function getFallbackAudio(kind: SoundKind): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  let el = htmlFallbackCache.get(kind);
  if (!el) {
    el = new Audio(SOUND_PATHS[kind]);
    el.preload = 'auto';
    el.volume = 0.78;
    htmlFallbackCache.set(kind, el);
  }
  return el;
}

export function unlockAudioContext(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  for (const kind of Object.keys(SOUND_PATHS) as SoundKind[]) {
    void ensureSoundLoaded(kind);
    getFallbackAudio(kind);
  }
}

function playSound(kind: SoundKind, pitchJitter = true): void {
  const ctx = getAudioContext();
  const buffer = decodedCache.get(kind);

  if (ctx && buffer) {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    if (pitchJitter) {
      src.playbackRate.value = 0.985 + Math.random() * 0.03;
    }
    gain.gain.value = 0.78;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
    return;
  }

  void ensureSoundLoaded(kind);
  const el = getFallbackAudio(kind);
  if (el) {
    el.currentTime = 0;
    void el.play().catch(() => {
      // ignore autoplay blocks prior to user interaction
    });
  }
}

export function playMoveSound(): void {
  playSound('move', true);
}

export function playCastleSound(): void {
  playSound('castle', false);
}

export function playCaptureSound(): void {
  playSound('capture', true);
}

export function playCheckSound(): void {
  playSound('check', false);
}

export function playCheckmateSound(): void {
  playSound('checkmate', false);
}
