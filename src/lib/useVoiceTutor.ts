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

  const cut = useCallback(() => {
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
      const cleaned = spokenChess(text);
      if (!cleaned) return;
      cut();

      const utter = new SpeechSynthesisUtterance(cleaned);
      utter.lang = lang;
      utter.rate = 1.02;

      const voices = window.speechSynthesis.getVoices();
      const deVoice = voices.find((v) => v.lang.toLowerCase().startsWith('de'));
      if (deVoice) utter.voice = deVoice;

      lastSpokenRef.current = cleaned;
      lastSpokenAtRef.current = Date.now();

      utter.onstart = () => {
        speakingRef.current = true;
        lastSpokenAtRef.current = Date.now();
        setSpeaking(true);
      };
      utter.onend = () => {
        speakingRef.current = false;
        lastSpokenAtRef.current = Date.now();
        setSpeaking(false);
      };
      utter.onerror = () => {
        speakingRef.current = false;
        setSpeaking(false);
      };

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        speakingRef.current = false;
        setSpeaking(false);
      }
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

        // Barge-in stop words interrupt TTS immediately
        if (combined && containsStopWord(combined)) {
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
