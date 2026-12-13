let audio;
const PROFILE = {
  move: { low: 132, high: 360, duration: .076, rumble: [.14, .38, 44] },
  capture: { low: 107, high: 292, duration: .107, rumble: [.34, .6, 73] },
  check: { low: 174, high: 440, duration: .117, rumble: [.23, .62, 82] },
  mate: { low: 146, high: 522, duration: .18, rumble: [.44, .7, 126] },
};

export function moveKind(san) {
  return san.endsWith('#') ? 'mate' : san.endsWith('+') ? 'check' : san.includes('x') ? 'capture' : 'move';
}

export function playMoveSound(kind, volume) {
  if (!volume || typeof AudioContext === 'undefined') return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
    const { low, high, duration } = PROFILE[kind];
    const t = audio.currentTime;
    const level = Math.min(1, Math.max(0, volume / 100));
    for (const [frequency, strength, decay] of [[low, .39, duration], [high, .15, duration * .54]]) {
      const tone = audio.createOscillator(), envelope = audio.createGain();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(frequency * 1.36, t);
      tone.frequency.exponentialRampToValueAtTime(frequency, t + .025);
      envelope.gain.setValueAtTime(.0001, t);
      envelope.gain.exponentialRampToValueAtTime(Math.max(.0002, strength * level), t + .005);
      envelope.gain.exponentialRampToValueAtTime(.0001, t + decay);
      tone.connect(envelope);
      envelope.connect(audio.destination);
      tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
      tone.start(t);
      tone.stop(t + decay + .012);
    }
  } catch { /* The visual impact is still available if audio is unavailable. */ }
}

export function playMoveRumble(kind) {
  const [strongMagnitude, weakMagnitude, duration] = PROFILE[kind].rumble;
  try {
    const actuator = Array.from(navigator.getGamepads?.() || [])
      .map(gamepad => gamepad?.vibrationActuator)
      .find(device => device?.playEffect && (!device.effects || device.effects.includes('dual-rumble')));
    if (actuator) void actuator.playEffect('dual-rumble', { strongMagnitude, weakMagnitude, duration }).catch(() => {});
  } catch { /* No compatible controller is available. */ }
}
