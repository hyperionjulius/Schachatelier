import { useCallback, useEffect, useRef, useState } from 'react';
import { spokenQuestion } from '../training/position.mjs';
import { message } from './ui.jsx';

const API = window.atelier;
const PIECES = { K: 'König', D: 'Dame', T: 'Turm', L: 'Läufer', S: 'Springer' };

export function spokenChess(text) {
  return text.replace(/\b(?:O|0)-(?:O|0)(?:-(?:O|0))?/g, value =>
    value.length > 3 ? 'lange Rochade' : 'kurze Rochade')
    .replace(/\b([KDTLS]?)([a-h1-8]{0,2})(x?)([a-h])([1-8])(?:=([DTLS]))?([+#])?/g,
      (_, piece, origin, capture, file, rank, promotion, mark) => [
        PIECES[piece], origin, capture && 'schlägt', file.toUpperCase() + ' ' + rank,
        promotion && 'wird ' + PIECES[promotion], mark === '#' ? 'matt' : mark === '+' ? 'Schach' : '',
      ].filter(Boolean).join(' '));
}

export function useTutorVoice(enabled, ask, cancel, context) {
  const [phase,setPhase] = useState('off');
  const [error,setError] = useState('');
  const [transcript,setTranscript] = useState('');
  const session = useRef(null);
  const latest = useRef({});
  latest.current = { ask, cancel };
  const interrupt = useCallback(() => {
    const active = session.current;
    if (!active) return;
    active.turn++;
    latest.current.cancel();
    void API.voiceCut().catch(() => {});
    setTranscript('');
    setPhase('listening');
  }, []);
  const stop = useCallback(() => {
    if (!session.current) return;
    session.current = null;
    latest.current.cancel();
    setTranscript(''); setPhase('off');
    void API.voiceStop().catch(() => {});
  }, []);
  const fail = (active,e) => {
    if (active && active === session.current) { setError(message(e)); stop(); }
  };
  async function hear(active, value) {
    const text = value?.trim().slice(0,2000);
    if (!text || session.current !== active) return;
    if (/^(stopp?|pause|ruhe|abbrechen)[.?!]?$/iu.test(text)) return interrupt();
    if (/^(voice|gespräch|sprachmodus) (beenden|stoppen)[.?!]?$/iu.test(text)) return stop();
    if (active.busy) interrupt();
    const id = ++active.turn;
    const valid = () => session.current === active && active.turn === id;
    active.busy = true;
    setTranscript(''); setPhase('thinking');
    try {
      const result = await latest.current.ask(spokenQuestion(text));
      if (!valid() || !result?.text) return;
      setPhase('speaking');
      await API.voiceSpeak({text: spokenChess(result.text).slice(0,1300)});
    } catch (e) { if(valid()) fail(active,e); }
    finally { if (valid()) { active.busy=false; setPhase('listening'); } }
  }
  useEffect(() => API?.onSpeech(packet => {
    const active = session.current;
    if (!active) return;
    if (packet.kind === 'partial') setTranscript(packet.text);
    if (packet.kind === 'unclear') setTranscript('Bitte wiederholen …');
    if (packet.kind === 'final') void hear(active, packet.text);
    if (packet.kind === 'ended') fail(active,packet.error || 'Die Spracherkennung wurde beendet.');
  }), []);
  useEffect(() => {
    if (!enabled) stop();
    window.addEventListener('blur',stop);
    return () => { window.removeEventListener('blur',stop); stop(); };
  },[enabled,context,stop]);
  async function toggle() {
    if (session.current) return stop();
    if (!enabled) return;
    const active = session.current = {turn:0,busy:false};
    setError(''); setTranscript(''); setPhase('starting');
    try {
      while (session.current === active) {
        const response = await API.voiceListen();
        if (session.current !== active) return;
        if (response.cancelled) return stop();
        if (!active.busy) setPhase('listening');
        // A continuous recognizer delivers further partials and turns via onSpeech.
        if (response.streaming) return;
        await hear(active,response.text);
      }
    } catch(e) { fail(active,e); }
  }
  return {phase,error,transcript,toggle,interrupt,isActive:()=>Boolean(session.current)};
}
