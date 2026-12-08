let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number,
  delaySec = 0,
  endFreq?: number,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + durationSec);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

export function playMoveSound(): void {
  playTone(190, 0.075, 'triangle', 0.18, 0, 95);
}

export function playCaptureSound(): void {
  playTone(320, 0.06, 'sawtooth', 0.16, 0, 110);
  playTone(140, 0.08, 'triangle', 0.18, 0.01, 75);
}

export function playCheckSound(): void {
  playMoveSound();
  playTone(587.33, 0.14, 'sine', 0.18, 0.03);
  playTone(880, 0.16, 'triangle', 0.12, 0.07);
}

export function playCheckmateSound(): void {
  playCaptureSound();
  playTone(523.25, 0.18, 'triangle', 0.2, 0.04);
  playTone(659.25, 0.2, 'triangle', 0.2, 0.16);
  playTone(783.99, 0.36, 'sine', 0.24, 0.28);
}
