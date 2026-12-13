import { annotatePv, german, inputChess } from '../chess/model.mjs';
import { OPENINGS } from '../training/library.mjs';
import { identifyOpening } from '../training/position.mjs';
import { SOL_LABEL, SOL_EFFORT } from './chatgpt.mjs';

export const LOCAL_PROVIDER = 'stockfish';
export const CLOUD_PROVIDER = 'chatgpt';

const SYSTEM = [
  'Du bist Schachtutor und erklärst auf Deutsch in kurzen, konkreten Sätzen. Sprich den Spieler mit du an.',
  'Verwende nur die mitgelieferten Schachfakten und geprüften Folgen als Belege.',
  'Erfinde keine Beispielzüge, Figurenfelder oder Bewertungszahlen. Unterscheide plausible Ideen von belegten Varianten.',
  'Nenne allgemein verständliche Schachprinzipien, soweit sie zu den gegebenen Daten passen.',
  'Frage bei einem Fehler zuerst nach der Absicht, wenn das beim Lernen hilft. Stelle höchstens eine Rückfrage.',
  'Beim Zugvergleich bezieht sich zugvergleich auf die Stellung vor dem Zug. Bezeichne hypothetische Antworten als Varianten.',
  'Wiederhole die FEN nicht im sichtbaren Text. Du spielst nie selbst einen Zug.',
  'Antworte als JSON mit text (deutscher Klartext) und evidence (Array numerischer Varianten-IDs aus stellung.lines).',
].join(' ');

const SHORT = 'Beginne direkt mit der wichtigsten Aussage. Antworte in höchstens zwei kurzen Sätzen und höchstens 28 Wörtern. Nutze maximal eine Varianten-ID.';
const DETAILED = 'Antworte in höchstens 110 Wörtern. Erkläre den entscheidenden Zusammenhang.';
const sentenceBreak = new Intl.Segmenter('de', { granularity: 'sentence' });

export function conciseText(value) {
  const clean = value.trim().replace(/\s+/gu, ' ');
  const sentences = Array.from(sentenceBreak.segment(clean), row => row.segment).slice(0, 2).join('').trim();
  const words = sentences.split(' ');
  if (words.length <= 28 && sentences.length <= 230) return sentences;
  const clipped = words.slice(0, 28).join(' ');
  return (clipped.length > 230 ? clipped.slice(0, 226).replace(/\s+\S*$/u, '') : clipped)
    .replace(/[,.!?;:\s]+$/u, '') + ' …';
}

export function evidenceFor(input, analysis) {
  const chess = inputChess(input);
  const recent = chess.history({ verbose: true }).at(-1);
  const lines = (analysis?.lines || []).map((row, id) => {
    const { uci, san } = annotatePv(chess.fen(), row.uci || [], 7);
    if (!uci.length) return null;
    const value = row.score.value;
    const score = row.score.type === 'mate' ? (value < 0 ? 'Matt für Schwarz in ' : 'Matt für Weiß in ') + Math.abs(value)
      : (value > 0 ? '+' : '') + (value / 100).toFixed(2);
    return { id: id + 1, san: san.map(german), uci, score };
  }).filter(Boolean);
  return {
    opening: OPENINGS[identifyOpening(chess.history(),input.fen)]?.name,
    fen: chess.fen(), pov: chess.turn() === 'w' ? 'Weiß' : 'Schwarz',
    history: chess.history().slice(-16).map(german),
    check: chess.isCheck(),
    last: recent ? { san: german(recent.san), from: recent.from, to: recent.to, piece: recent.piece, capture: recent.captured || null } : null,
    lines,
  };
}

function fallback(facts, comparison, detailed) {
  if (comparison) {
    const played = german(comparison.gespielt), reply = german(comparison.gespielteLinie?.[1]);
    const alternative = german(comparison.bessereLinien?.[0]?.[0]);
    const stronger = comparison.verlust >= 35 && alternative && alternative !== played;
    if (reply?.endsWith('#')) return 'Nach ' + played + ' drohte sofort Matt durch ' + reply.replace('#', '') + '.'
      + (stronger ? ' Stärker war ' + alternative + '.' : '');
    if(stronger && comparison.idee) return comparison.idee+' '+(comparison.folge || 'Vergleiche das mit '+played+'.');
    if (stronger) return (comparison.folge ? comparison.folge + ' ' : '') + 'Stärker als ' + played + ' war ' + alternative + '.';
    const next = facts.lines[0]?.san[0];
    if (played) return played + ' hält sich gut.' + (next ? ' Prüfe jetzt ' + next + '.' : '');
  }
  if (!facts.lines.length) return 'Prüfe, wer am Zug ist und welche unmittelbare Drohung die Stellung bestimmt.';
  const best = facts.lines[0];
  const next = best.san[1];
  const lead = (facts.check ? facts.pov + ' steht im Schach. ' : '') + 'Prüfe ' + best.san[0] + '.';
  if (!next) return lead;
  return lead + (detailed ? ' Stockfish rechnet ' + best.san.join(' · ') + '.'
    : ' Welche Idee hast du nach ' + next + '?');
}

function checkedAnswer(text, facts, detailed) {
  if (typeof text !== 'string' || text.length > 10_000) return null;
  try {
    const answer = JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1'));
    if (typeof answer.text !== 'string' || !answer.text.trim() || answer.text.length > 2000 || !Array.isArray(answer.evidence)) return null;
    const shown = detailed ? answer.text.trim() : conciseText(answer.text);
    const allowed = new Set(facts.lines.map(line => line.id));
    if (answer.evidence.some(id => !allowed.has(id))) return null;
    const mentioned = shown.match(/\b[a-h][1-8][a-h][1-8][qrbn]?\b/g) || [];
    const witnessed = new Set(facts.lines.flatMap(line => line.uci));
    if (facts.last) witnessed.add(facts.last.from + facts.last.to);
    if (mentioned.some(move => !witnessed.has(move))) return null;
    return {
      source: SOL_LABEL + ' · ' + SOL_EFFORT,
      text: shown,
      lines: facts.lines.filter(line => answer.evidence.includes(line.id)).slice(0, detailed ? 3 : 1),
    };
  } catch {
    return null;
  }
}

function failureNotice(reason) {
  switch (reason) {
    case 'signin':
      return 'Verbinde deinen ChatGPT-Zugang für Antworten von GPT‑6.2 Sol.';
    case 'model':
      return 'GPT‑6.2 Sol ist für diesen ChatGPT-Zugang gerade nicht verfügbar.';
    case 'subscription_sharing_usage_limit_exceeded':
      return 'Das ChatGPT-Nutzungslimit für diese Verbindung ist erreicht.';
    case 'subscription_sharing_usage_unavailable':
      return 'Dein ChatGPT-Tarif kann diese Anfrage gerade nicht übernehmen.';
    case 'timeout':
      return 'Stockfish hat bereits einen Hinweis. ChatGPT braucht gerade länger.';
    case 'invalid_answer':
      return 'Die GPT-Antwort ließ sich nicht anhand der berechneten Varianten anzeigen.';
    default:
      return 'GPT‑6.2 Sol konnte die Anfrage gerade nicht beantworten.';
  }
}

export async function tutorReply({ text, signal, input, analysis, comparison, provider, history, connection, detailed = false, onPreview }) {
  const facts = evidenceFor(input, analysis);
  const openingQuestion = /eröffnung|ponziani|welche variante/iu.test(text);
  const local = openingQuestion && !facts.opening && !comparison
    ? facts.history.length ? 'Für diese Zugfolge habe ich noch keinen eindeutigen Eröffnungsnamen.' : 'Das ist die Grundstellung. Erst die nächsten Züge bestimmen die Eröffnung.'
    : openingQuestion && facts.opening && !comparison ?
    facts.opening === 'Ponziani-Eröffnung' ? 'Du spielst die Ponziani-Eröffnung. Mit c3 bereitest du d4 vor und stützt das Zentrum.' : 'Die Zugfolge gehört zur Eröffnung „'+facts.opening+'“.'
    : fallback(facts, comparison, detailed);
  const hint = { text: detailed ? local : conciseText(local), source: 'Stockfish-Hinweis · lokal',
    lines: openingQuestion || comparison && comparison.verlust >= 35 ? [] : facts.lines.slice(0, detailed ? 2 : 1) };
  if (provider === LOCAL_PROVIDER) return hint;
  onPreview?.({ ...hint, text: conciseText(local), lines: [] });

  const recent = Array.isArray(history) ? history.slice(-(detailed ? 6 : 4)).filter(item =>
    item && (item.role === 'assistant' || item.role === 'user') && typeof item.text === 'string') : [];
  const messages = recent.map(item => ({ role: item.role, content: item.text.slice(0, 1000) }));
  messages.push({
    role: 'user',
    content: JSON.stringify({ frage: text.slice(0, 2000), stellung: facts, zugvergleich: comparison }),
  });
  try {
    const response = await connection.ask({ abort:signal, input: messages, instructions: SYSTEM + ' ' + (detailed ? DETAILED : SHORT) });
    if (response.unavailable) return { ...hint, notice: failureNotice(response.unavailable) };
    return checkedAnswer(response.text, facts, detailed) || { ...hint, notice: failureNotice('invalid_answer') };
  } catch (error) {
    return { ...hint, notice: failureNotice(error?.name === 'TimeoutError' ? 'timeout' : error?.code) };
  }
}
