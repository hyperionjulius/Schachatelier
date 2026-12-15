import { useCallback, useEffect, useRef, useState } from 'react';
import { spokenChess, spokenQuestion } from './moveFeedback';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const STOP_WORDS = new Set(['stopp', 'stop', 'pause', 'ruhe', 'abbrechen', 'leise', 'halt']);

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function normalizeForEcho(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-zäöüß0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isEchoOfSpoken(transcript: string, lastSpoken: string, spokenAt: number): boolean {
  if (!lastSpoken) return false;
  if (Date.now() - spokenAt > 12_000) return false;
  const a = normalizeForEcho(transcript);
  const b = normalizeForEcho(lastSpoken);
  if (!a || !b) return false;
  if (b.includes(a) && a.length >= 6) return true;
  const aWords = a.split(' ').filter((w) => w.length > 2);
  if (!aWords.length) return false;
  const bSet = new Set(b.split(' '));
  const overlap = aWords.filter((w) => bSet.has(w)).length / aWords.length;
  return overlap >= 0.7;
}

// Natürliche (neuronale) Stimmen zuerst, alte Desktop-Stimmen (Hedda, Stefan …) zuletzt.
const PREFERRED_VOICE_HINTS: [RegExp, number][] = [
  [/online \(natural\)|natural/i, 120],
  [/neural/i, 110],
  [/google deutsch|google/i, 100],
  [/\b(katja|conrad|amala|killian|seraphina|florian|vicki|anna|petra|markus|helena|yannick)\b/i, 80],
];
const LEGACY_VOICE_HINTS = /\b(hedda|stefan|hortense|desktop)\b/i;

function voiceScore(v: SpeechSynthesisVoice, lang: string): number {
  let score = 0;
  for (const [re, pts] of PREFERRED_VOICE_HINTS) {
    if (re.test(v.name)) {
      score += pts;
      break;
    }
  }
  if (LEGACY_VOICE_HINTS.test(v.name)) score -= 60;
  if (!v.localService) score += 10;
  if (v.lang.toLowerCase() === lang.toLowerCase()) score += 5;
  return score;
}

export function pickGermanVoice(voices: SpeechSynthesisVoice[], lang = 'de-DE'): SpeechSynthesisVoice | null {
  const prefix = lang.slice(0, 2).toLowerCase();
  const candidates = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(prefix));
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) => voiceScore(b, lang) - voiceScore(a, lang))[0];
}

/** Entfernt Markdown/Formatierung, damit die Sprachausgabe keine Sternchen, Backticks oder Aufzählungszeichen vorliest. */
export function stripMarkdownForSpeech(text: string): string {
  return (
    text
      // Codeblöcke komplett weglassen
      .replace(/```[\s\S]*?```/g, ' ')
      // Links: [Text](url) -> Text
      .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
      // nackte URLs nicht vorlesen
      .replace(/https?:\/\/\S+/g, ' ')
      // Überschriften und Zitate
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}>\s?/gm, '')
      // Aufzählungszeichen (keine nummerierten Listen: "1. e4" ist ein Zug!)
      .replace(/^\s*[-*+•–]\s+/gm, '')
      // Fett/Kursiv/Code
      .replace(/\*\*|__/g, '')
      .replace(/(^|[\s(])\*(?=\S)|(?<=\S)\*(?=[\s).,;:!?]|$)/g, '$1')
      .replace(/`/g, '')
      .replace(/\*/g, ' ')
      // Tabellenstriche
      .replace(/\s*\|\s*/g, ', ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim()
  );
}

/** Teilt lange Texte in Sätze (Chrome bricht sehr lange Äußerungen sonst nach ~15 s ab). */
function chunkForSpeech(text: string, maxLen = 220): string[] {
  const sentences = text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (!cur) cur = s;
    else if ((cur + ' ' + s).length <= maxLen) cur += ` ${s}`;
    else {
      chunks.push(cur);
      cur = s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function containsStopWord(text: string): boolean {
  const words = normalizeForEcho(text).split(' ');
  return words.some((w) => STOP_WORDS.has(w));
}

export interface UseVoiceTutorOptions {
  onTranscript?: (text: string) => void;
  lang?: string;
}

export interface VoiceTutorState {
  supported: boolean;
  listening: boolean;
  speaking: boolean;
  partial: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  speak: (text: string) => void;
  cut: () => void;
}

export function useVoiceTutor(options: UseVoiceTutorOptions = {}): VoiceTutorState {
  const { onTranscript, lang = 'de-DE' } = options;
  const [supported] = useState(() => getRecognitionCtor() !== null);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const lastSpokenRef = useRef('');
  const lastSpokenAtRef = useRef(0);
  const speakingRef = useRef(false);
  const speakGenRef = useRef(0);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);

  // Stimmen laden asynchron (Chrome/Edge liefern sie erst nach "voiceschanged")
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const refresh = () => {
      try {
        voiceRef.current = pickGermanVoice(synth.getVoices(), lang);
      } catch {
        voiceRef.current = null;
      }
    };
    refresh();
    synth.addEventListener?.('voiceschanged', refresh);
    return () => synth.removeEventListener?.('voiceschanged', refresh);
  }, [lang]);

  const cut = useCallback(() => {
    speakGenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    speakingRef.current = false;
    setSpeaking(false);
  }, []);

  const stop = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
    setListening(false);
    setPartial('');
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const cleaned = spokenChess(stripMarkdownForSpeech(text));
      if (!cleaned) return;
      cut();
      const gen = speakGenRef.current;
      const synth = window.speechSynthesis;

      if (!voiceRef.current) voiceRef.current = pickGermanVoice(synth.getVoices(), lang);
      const voice = voiceRef.current;
      const chunks = chunkForSpeech(cleaned);

      lastSpokenRef.current = cleaned;
      lastSpokenAtRef.current = Date.now();
      speakingRef.current = true;
      setSpeaking(true);

      const finish = () => {
        if (speakGenRef.current !== gen) return;
        speakingRef.current = false;
        lastSpokenAtRef.current = Date.now();
        setSpeaking(false);
      };

      chunks.forEach((chunk, idx) => {
        const utter = new SpeechSynthesisUtterance(chunk);
        utter.lang = voice?.lang ?? lang;
        if (voice) utter.voice = voice;
        utter.rate = 1;
        utter.onstart = () => {
          if (speakGenRef.current !== gen) return;
          lastSpokenAtRef.current = Date.now();
        };
        if (idx === chunks.length - 1) utter.onend = finish;
        utter.onerror = finish;
        try {
          synth.speak(utter);
        } catch {
          finish();
        }
      });
    },
    [cut, lang],
  );

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setError('Spracherkennung wird von diesem Browser nicht unterstützt.');
      return;
    }

    stop();
    setError(null);

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setListening(true);
        setError(null);
      };

      rec.onerror = (ev) => {
        if (ev.error === 'aborted' || ev.error === 'no-speech') return;
        const msg =
          ev.error === 'not-allowed'
            ? 'Mikrofon-Zugriff wurde verweigert.'
            : `Spracherkennung fehlgeschlagen (${ev.error}).`;
        setError(msg);
        setListening(false);
      };

      rec.onend = () => {
        setListening(false);
        setPartial('');
        if (recRef.current === rec) recRef.current = null;
      };

      rec.onresult = (ev) => {
        let interim = '';
        let finalText = '';

        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) finalText += ` ${text}`;
          else interim += ` ${text}`;
        }

        const combined = `${interim} ${finalText}`.trim();

        // Stoppwörter unterbrechen nur eine laufende Vorlesung (beim Diktieren bleibt "halt" normaler Text)
        if (combined && speakingRef.current && containsStopWord(combined)) {
          cut();
          setPartial('');
          return;
        }

        // Echo guard while speaking or shortly after TTS ended
        if (
          combined &&
          (speakingRef.current || Date.now() - lastSpokenAtRef.current < 1600) &&
          isEchoOfSpoken(combined, lastSpokenRef.current, lastSpokenAtRef.current)
        ) {
          return;
        }

        // User started speaking genuinely while TTS is playing -> barge-in
        if (speakingRef.current && combined.length >= 4) {
          cut();
        }

        setPartial(interim.trim());

        const cleanFinal = spokenQuestion(finalText.trim());
        if (cleanFinal) {
          setPartial('');
          onTranscriptRef.current?.(cleanFinal);
        }
      };

      recRef.current = rec;
      rec.start();
    } catch {
      setError('Spracherkennung konnte nicht gestartet werden.');
      setListening(false);
    }
  }, [cut, lang, stop]);

  // Automatically stop STT & TTS on unmount and window blur
  useEffect(() => {
    const onBlur = () => {
      stop();
      cut();
    };
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      stop();
      cut();
    };
  }, [stop, cut]);

  return {
    supported,
    listening,
    speaking,
    partial,
    error,
    start,
    stop,
    speak,
    cut,
  };
}
