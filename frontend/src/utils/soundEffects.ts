let audioCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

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

export function unlockAudioContext(): void {
  getAudioContext();
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.12);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

interface WoodTapOptions {
  delaySec?: number;
  clickFreq: number;
  clickQ: number;
  clickGain: number;
  clickDecaySec: number;
  bodyStartFreq: number;
  bodyEndFreq: number;
  bodyGain: number;
  bodyDecaySec: number;
  hollowFreq?: number;
  hollowGain?: number;
}

/**
 * Synthesizes an acoustic wooden chess piece striking a wooden board:
 *  1) A short bandpass-filtered transient for hard wood-on-wood contact.
 *  2) A hollow wooden cavity knock + damped board thock underneath.
 */
function playWoodImpact({
  delaySec = 0,
  clickFreq,
  clickQ,
  clickGain,
  clickDecaySec,
  bodyStartFreq,
  bodyEndFreq,
  bodyGain,
  bodyDecaySec,
  hollowFreq = 310,
  hollowGain = 0.14,
}: WoodTapOptions): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const jitter = 0.96 + Math.random() * 0.08;
  const now = ctx.currentTime + delaySec;

  // 1. Sharp wooden grain contact click
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);

  const clickFilter = ctx.createBiquadFilter();
  clickFilter.type = 'bandpass';
  clickFilter.frequency.setValueAtTime(clickFreq * jitter, now);
  clickFilter.Q.setValueAtTime(clickQ, now);

  const clickEnv = ctx.createGain();
  clickEnv.gain.setValueAtTime(0.0001, now);
  clickEnv.gain.linearRampToValueAtTime(clickGain, now + 0.0018);
  clickEnv.gain.exponentialRampToValueAtTime(0.0001, now + clickDecaySec);

  noiseSrc.connect(clickFilter);
  clickFilter.connect(clickEnv);
  clickEnv.connect(ctx.destination);
  noiseSrc.start(now);
  noiseSrc.stop(now + clickDecaySec + 0.01);

  // 2. Hollow wooden box mid-low body knock
  const boxSrc = ctx.createBufferSource();
  boxSrc.buffer = getNoiseBuffer(ctx);

  const boxFilter = ctx.createBiquadFilter();
  boxFilter.type = 'bandpass';
  boxFilter.frequency.setValueAtTime(hollowFreq * jitter, now);
  boxFilter.Q.setValueAtTime(3.2, now);

  const boxEnv = ctx.createGain();
  boxEnv.gain.setValueAtTime(0.0001, now);
  boxEnv.gain.linearRampToValueAtTime(hollowGain, now + 0.003);
  boxEnv.gain.exponentialRampToValueAtTime(0.0001, now + bodyDecaySec);

  boxSrc.connect(boxFilter);
  boxFilter.connect(boxEnv);
  boxEnv.connect(ctx.destination);
  boxSrc.start(now);
  boxSrc.stop(now + bodyDecaySec + 0.01);

  // 3. Weighted base thock (solid board cavity resonance)
  const osc = ctx.createOscillator();
  const bodyEnv = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(bodyStartFreq * jitter, now);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(35, bodyEndFreq * jitter),
    now + bodyDecaySec,
  );

  bodyEnv.gain.setValueAtTime(0.0001, now);
  bodyEnv.gain.linearRampToValueAtTime(bodyGain, now + 0.0025);
  bodyEnv.gain.exponentialRampToValueAtTime(0.0001, now + bodyDecaySec);

  osc.connect(bodyEnv);
  bodyEnv.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + bodyDecaySec + 0.015);
}

function playMarimbaTone(
  freq: number,
  durationSec: number,
  gainPeak: number,
  delaySec: number,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);

  overtone.type = 'triangle';
  overtone.frequency.setValueAtTime(freq * 2, now);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(freq * 2.4, now);

  const overtoneGain = ctx.createGain();
  overtoneGain.gain.setValueAtTime(0.18, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(filter);
  overtone.connect(overtoneGain);
  overtoneGain.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  overtone.start(now);
  osc.stop(now + durationSec + 0.015);
  overtone.stop(now + durationSec + 0.015);
}

export function playMoveSound(): void {
  playWoodImpact({
    clickFreq: 960,
    clickQ: 2.6,
    clickGain: 0.42,
    clickDecaySec: 0.024,
    bodyStartFreq: 185,
    bodyEndFreq: 68,
    bodyGain: 0.28,
    bodyDecaySec: 0.052,
    hollowFreq: 315,
    hollowGain: 0.22,
  });
}

export function playCastleSound(): void {
  playWoodImpact({
    delaySec: 0,
    clickFreq: 920,
    clickQ: 2.5,
    clickGain: 0.38,
    clickDecaySec: 0.022,
    bodyStartFreq: 180,
    bodyEndFreq: 68,
    bodyGain: 0.26,
    bodyDecaySec: 0.048,
    hollowFreq: 300,
    hollowGain: 0.2,
  });
  playWoodImpact({
    delaySec: 0.072,
    clickFreq: 1040,
    clickQ: 2.8,
    clickGain: 0.42,
    clickDecaySec: 0.024,
    bodyStartFreq: 195,
    bodyEndFreq: 72,
    bodyGain: 0.28,
    bodyDecaySec: 0.054,
    hollowFreq: 340,
    hollowGain: 0.22,
  });
}

export function playCaptureSound(): void {
  // Subtle initial piece-tap when sliding captured piece off
  playWoodImpact({
    delaySec: 0,
    clickFreq: 1450,
    clickQ: 3.2,
    clickGain: 0.26,
    clickDecaySec: 0.015,
    bodyStartFreq: 260,
    bodyEndFreq: 120,
    bodyGain: 0.12,
    bodyDecaySec: 0.022,
    hollowFreq: 480,
    hollowGain: 0.14,
  });
  // Solid weighted wood slam onto square
  playWoodImpact({
    delaySec: 0.024,
    clickFreq: 1120,
    clickQ: 2.2,
    clickGain: 0.56,
    clickDecaySec: 0.032,
    bodyStartFreq: 225,
    bodyEndFreq: 62,
    bodyGain: 0.36,
    bodyDecaySec: 0.068,
    hollowFreq: 345,
    hollowGain: 0.3,
  });
}

export function playCheckSound(): void {
  playWoodImpact({
    clickFreq: 1180,
    clickQ: 2.6,
    clickGain: 0.48,
    clickDecaySec: 0.028,
    bodyStartFreq: 210,
    bodyEndFreq: 72,
    bodyGain: 0.32,
    bodyDecaySec: 0.058,
    hollowFreq: 360,
    hollowGain: 0.26,
  });
  // Warm wooden block / marimba alert accent
  playMarimbaTone(587.33, 0.14, 0.16, 0.025);
  playMarimbaTone(880, 0.15, 0.11, 0.06);
}

export function playCheckmateSound(): void {
  playCaptureSound();
  playMarimbaTone(523.25, 0.22, 0.18, 0.055);
  playMarimbaTone(659.25, 0.24, 0.18, 0.165);
  playMarimbaTone(783.99, 0.42, 0.22, 0.28);
}
