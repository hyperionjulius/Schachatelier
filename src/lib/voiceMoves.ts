// Züge per Stimme: deutsche Spracherkennung („Springer f drei“, „e vier“, „kurze Rochade“) in Zugtext umwandeln.
import { useCallback, useEffect, useRef, useState } from 'react';

const PIECES: Record<string, string> = {
  springer: 'S',
  pferd: 'S',
  läufer: 'L',
  laeufer: 'L',
  turm: 'T',
  dame: 'D',
  königin: 'D',
  koenigin: 'D',
  könig: 'K',
  koenig: 'K',
  bauer: '',
  knight: 'N',
  bishop: 'B',
  rook: 'R',
  queen: 'Q',
  king: 'K',
  pawn: '',
};

const FILES: Record<string, string> = {
  a: 'a', ah: 'a',
  b: 'b', be: 'b', bee: 'b',
  c: 'c', ce: 'c', zeh: 'c', cee: 'c', see: 'c',
  d: 'd', de: 'd', dee: 'd',
  e: 'e', eh: 'e',
  f: 'f', ef: 'f', eff: 'f',
  g: 'g', ge: 'g', gee: 'g',
  h: 'h', ha: 'h', hah: 'h',
};

const NUMBERS: Record<string, string> = {
  eins: '1', ein: '1', one: '1',
  zwei: '2', zwo: '2', two: '2',
  drei: '3', three: '3',
  vier: '4', four: '4', for: '4',
  fünf: '5', fuenf: '5', five: '5',
  sechs: '6', six: '6',
  sieben: '7', seven: '7',
  acht: '8', eight: '8',
};

/**
 * Wandelt eine gesprochene Eingabe in eine Zugnotation um, die parseFlexibleSan versteht.
 * Beispiele: „Springer f drei“ → „Sf3“, „e vier“ → „e4“, „Läufer schlägt c sechs“ → „Lxc6“,
 * „kurze Rochade“ → „O-O“, „e acht Dame“ → „e8=D“.
 */
export function spokenToMove(text: string): string {
  const t = text
    .toLowerCase()
    .replace(/[.,!?;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return '';
  if (/lange\s+rochade|rochade\s+lang|o-o-o|0-0-0|queen\s*side\s+castl/.test(t)) return 'O-O-O';
  if (/kurze\s+rochade|rochade\s+kurz|^rochade$|o-o|0-0|king\s*side\s+castl|^castle/.test(t)) return 'O-O';

  // Zusammengeschriebenes wie „e4“, „sf3“ oder „f3“ bleibt erhalten
  const words = t.replace(/([a-h])([1-8])/g, '$1 $2').split(' ');
  let out = '';
  let promo = '';
  let sawSquare = false;
  for (const w of words) {
    if (w in PIECES) {
      if (sawSquare) promo = PIECES[w] || promo;
      else out += PIECES[w];
      continue;
    }
    if (w === 'schlägt' || w === 'schlaegt' || w === 'nimmt' || w === 'takes' || w === 'x' || w === 'mal') {
      out += 'x';
      continue;
    }
    if (w in FILES) {
      out += FILES[w];
      continue;
    }
    if (w in NUMBERS) {
      out += NUMBERS[w];
      sawSquare = true;
      continue;
    }
    if (/^[1-8]$/.test(w)) {
      out += w;
      sawSquare = true;
      continue;
    }
    if (/^[kdtlsqrbn]$/.test(w)) {
      out += w.toUpperCase();
      continue;
    }
    // Füllwörter („nach“, „auf“, „zieht“, „schach“ …) ignorieren
  }
  if (promo) out += `=${promo}`;
  return out;
}

interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string }; length: number } & Record<number, { transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function recCtor(): (new () => Rec) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechInputSupported = () => !!recCtor();

/**
 * Dauerhaftes Zuhören für Zugeingaben. onPhrase bekommt alle erkannten Alternativen,
 * die Seite probiert sie der Reihe nach als Zug.
 */
export function useMoveDictation(onPhrase: (alternatives: string[]) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);
  const wanted = useRef(false);
  const cb = useRef(onPhrase);
  cb.current = onPhrase;

  const stop = useCallback(() => {
    wanted.current = false;
    rec.current?.abort();
    rec.current = null;
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const Ctor = recCtor();
    if (!Ctor) {
      setError('Dieser Browser unterstützt keine Spracheingabe (am besten Chrome oder Edge).');
      return;
    }
    setError(null);
    wanted.current = true;
    const r = new Ctor();
    r.lang = 'de-DE';
    r.continuous = true;
    r.interimResults = false;
    r.maxAlternatives = 4;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) continue;
        const alts: string[] = [];
        for (let k = 0; k < res.length; k++) if (res[k]?.transcript) alts.push(res[k].transcript);
        if (alts.length) cb.current(alts);
      }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Mikrofon nicht erlaubt. Spracheingabe braucht HTTPS oder localhost und eine Freigabe im Browser.');
        wanted.current = false;
      }
    };
    r.onend = () => {
      // Chrome beendet die Erkennung nach Pausen – solange gewünscht, neu starten
      if (wanted.current) {
        try {
          r.start();
          return;
        } catch {
          // fällt durch
        }
      }
      setListening(false);
    };
    try {
      r.start();
      rec.current = r;
      setListening(true);
    } catch {
      setError('Spracheingabe konnte nicht gestartet werden.');
    }
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { listening, error, start, stop };
}

/** Kurze Sprachausgabe auf Deutsch */
export function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    const de = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('de'));
    if (de) u.voice = de;
    window.speechSynthesis.speak(u);
  } catch {
    // ignorieren
  }
}
