import { useStore } from './store';

type SoundName = 'move' | 'capture' | 'check' | 'notify' | 'error' | 'confirm' | 'lowtime' | 'victory' | 'defeat' | 'success';

const FILES: Record<string, string> = {
  move: 'Move',
  capture: 'Capture',
  notify: 'GenericNotify',
  error: 'Error',
  confirm: 'Confirmation',
  lowtime: 'LowTime',
};

const cache: Record<string, HTMLAudioElement> = {};
let ctx: AudioContext | null = null;

function tone(freqs: number[], dur = 0.12, type: OscillatorType = 'sine', gap = 0.09) {
  try {
    ctx ??= new AudioContext();
    const vol = useStore.getState().settings.volume * 0.18;
    freqs.forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = type;
      o.frequency.value = f;
      const t0 = ctx!.currentTime + i * gap;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(ctx!.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    });
  } catch {
    /* kein Audio verfügbar */
  }
}

export function playSound(name: SoundName) {
  const { sound, volume } = useStore.getState().settings;
  // kurze Vibration bei Fehlern (Handy)
  if (name === 'error') navigator.vibrate?.(90);
  if (!sound) return;
  if (name === 'victory' || name === 'success') return tone([523.25, 659.25, 783.99, 1046.5], 0.22, 'triangle', 0.08);
  if (name === 'defeat') return tone([392, 329.63, 261.63], 0.3, 'triangle', 0.14);
  const file = FILES[name === 'check' ? 'move' : name];
  if (!file) return;
  let a = cache[file];
  if (!a) {
    a = new Audio(`${import.meta.env.BASE_URL}sound/${file}.mp3`);
    cache[file] = a;
  }
  const node = a.cloneNode() as HTMLAudioElement;
  node.volume = Math.max(0, Math.min(1, volume));
  node.play()?.catch?.(() => {});
}

export function moveSound(san: string) {
  if (san.includes('#') || san.includes('+')) playSound('check');
  else if (san.includes('x')) playSound('capture');
  else playSound('move');
}
