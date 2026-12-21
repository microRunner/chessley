type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'gameEnd' | 'success' | 'error';

let audioCtx: AudioContext | null = null;
let soundEnabledGlobal = true;

export function setSoundEnabled(enabled: boolean) {
  soundEnabledGlobal = enabled;
}

function getCtx(): AudioContext | null {
  if (!soundEnabledGlobal || typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(
  ctx: AudioContext,
  freq: number,
  duration: number,
  type: OscillatorType = 'triangle',
  gainPeak = 0.14,
  startOffset = 0
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playChessSound(kind: SoundKind) {
  const ctx = getCtx();
  if (!ctx) return;

  switch (kind) {
    case 'move':
      tone(ctx, 210, 0.065, 'triangle', 0.14);
      break;
    case 'capture':
      tone(ctx, 150, 0.09, 'sawtooth', 0.12);
      tone(ctx, 95, 0.07, 'triangle', 0.14, 0.02);
      break;
    case 'check':
      tone(ctx, 520, 0.09, 'sine', 0.14);
      tone(ctx, 680, 0.12, 'sine', 0.14, 0.07);
      break;
    case 'castle':
      tone(ctx, 210, 0.06, 'triangle', 0.12);
      tone(ctx, 260, 0.07, 'triangle', 0.14, 0.08);
      break;
    case 'promote':
      tone(ctx, 440, 0.09, 'sine', 0.12);
      tone(ctx, 660, 0.14, 'sine', 0.14, 0.08);
      break;
    case 'gameEnd':
      tone(ctx, 330, 0.14, 'sine', 0.12);
      tone(ctx, 392, 0.14, 'sine', 0.12, 0.12);
      tone(ctx, 523, 0.24, 'sine', 0.14, 0.24);
      break;
    case 'success':
      tone(ctx, 523, 0.1, 'sine', 0.14);
      tone(ctx, 784, 0.18, 'sine', 0.14, 0.09);
      break;
    case 'error':
      tone(ctx, 180, 0.14, 'sawtooth', 0.1);
      tone(ctx, 140, 0.16, 'sawtooth', 0.09, 0.1);
      break;
  }
}
