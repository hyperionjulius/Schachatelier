import { Chess } from 'chess.js';
import { formatSan, isHanging, turnColor } from './chess';
import type { MoveFeedbackData } from './moveFeedback';

export interface TutorLineInput {
  uci: string[];
  san: string[];
  scoreText: string;
  cp?: number;
  mate?: number;
}

export interface TutorEvidence {
  label: string;
  uci: string[];
  san?: string[];
}

export type TutorAction =
  | { type: 'toggle_engine'; on: boolean }
  | { type: 'start_bot_game'; color?: 'white' | 'black'; elo?: number }
  | { type: 'play_moves'; sans: string[]; fork?: boolean }
  | { type: 'draw_arrows'; arrows: { from: string; to: string; color?: 'green' | 'red' | 'blue' | 'yellow' }[] }
  | { type: 'navigate'; direction: 'first' | 'prev' | 'next' | 'last' }
  | { type: 'flip_board'; orientation?: 'white' | 'black' };

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  source?: 'cloud' | 'local';
  evidence?: TutorEvidence[];
  actions?: TutorAction[];
}

export interface TutorAskPayload {
  sessionKey: string;
  question: string;
  fen: string;
  lines: TutorLineInput[];
  opening?: string;
  moveComparison?: MoveFeedbackData | null;
  style?: 'brief' | 'detailed';
  history?: { role: 'user' | 'assistant'; text: string }[];
  pgn?: string;
}

export interface TutorReply {
  reply: string;
  source: 'cloud' | 'local';
  provider?: string;
  evidence: TutorEvidence[];
  actions?: TutorAction[];
}

export interface TutorStatus {
  available: boolean;
  mode: 'cloud' | 'local';
  provider?: string;
  model?: string;
  label: string;
}

const PIECE_DE: Record<string, string> = {
  p: 'Bauer',
  n: 'Springer',
  b: 'Läufer',
  r: 'Turm',
  q: 'Dame',
  k: 'König',
};

function toDeLine(sans: string[], max = 5): string {
  return sans
    .slice(0, max)
    .map((s) => formatSan(s, 'de'))
    .join(' ');
}

function evalAssessment(line: TutorLineInput | undefined): string {
  if (!line) return 'Die Stellung wird noch berechnet.';
  if (line.mate !== undefined) {
    if (line.mate > 0) return `Weiß hat ein erzwungenes Matt in ${Math.abs(line.mate)} Zügen.`;
    if (line.mate < 0) return `Schwarz hat ein erzwungenes Matt in ${Math.abs(line.mate)} Zügen.`;
    return 'Die Stellung ist Matt.';
  }
  const cp = line.cp ?? 0;
  if (Math.abs(cp) < 40) return 'Die Stellung ist im Wesentlichen ausgeglichen.';
  if (cp >= 250) return `Weiß steht klar auf Gewinn (${line.scoreText}).`;
  if (cp <= -250) return `Schwarz steht klar auf Gewinn (${line.scoreText}).`;
  if (cp > 0) return `Weiß hat einen spürbaren Vorteil (${line.scoreText}).`;
  return `Schwarz hat einen spürbaren Vorteil (${line.scoreText}).`;
}

/**
 * Lokaler Stockfish-Tutor-Fallback (funktioniert komplett offline und in `vite dev`).
 */
export function buildClientLocalReply(payload: TutorAskPayload): TutorReply {
  const { question, fen, lines, opening, moveComparison, style = 'brief' } = payload;
  const q = question.toLowerCase();
  const detailed = style === 'detailed';
  const side = turnColor(fen);
  const sideLabel = side === 'white' ? 'Weiß' : 'Schwarz';
  const top = lines[0];
  const second = lines[1];
  const evidence: TutorEvidence[] = [];

  if (top?.uci?.length) {
    const firstDe = top.san[0] ? formatSan(top.san[0], 'de') : top.uci[0];
    evidence.push({
      label: `Hauptvariante: ${firstDe} (${top.scoreText})`,
      uci: top.uci.slice(0, 6),
      san: top.san.slice(0, 6),
    });
  }
  if (second?.uci?.length && detailed) {
    const altDe = second.san[0] ? formatSan(second.san[0], 'de') : second.uci[0];
    evidence.push({
      label: `Alternative: ${altDe} (${second.scoreText})`,
      uci: second.uci.slice(0, 6),
      san: second.san.slice(0, 6),
    });
  }

  // 1. Frage zum letzten Zug / Fehler
  if (
    moveComparison &&
    /(letzte|zug|fehler|warum|falsch|besser|ungenau|vergleich|gespielt)/.test(q)
  ) {
    const parts: string[] = [];
    parts.push(
      `Dein Zug ${moveComparison.playedSan} wurde als „${moveComparison.label}“ eingestuft${
        moveComparison.lossCp >= 35 ? ` (ca. ${(moveComparison.lossCp / 100).toFixed(1)} Bauern Verlust)` : ''
      }.`,
    );
    parts.push(moveComparison.consequence);
    if (moveComparison.bestSan && moveComparison.bestUci !== moveComparison.playedUci) {
      parts.push(`Besser war ${moveComparison.bestSan}: ${moveComparison.betterIdea}`);
    }
    if (detailed && moveComparison.bestLineSan.length > 1) {
      parts.push(`Stärkste Fortsetzung: ${moveComparison.bestLineSan.slice(0, 5).join(' ')}.`);
    }

    const cmpEvidence: TutorEvidence[] = [];
    if (moveComparison.bestLineUci?.length) {
      cmpEvidence.push({
        label: `Besser: ${moveComparison.bestSan}`,
        uci: moveComparison.bestLineUci,
        san: moveComparison.bestLineSan,
      });
    }
    if (moveComparison.playedLineUci?.length && moveComparison.bestUci !== moveComparison.playedUci) {
      cmpEvidence.push({
        label: `Gespielt: ${moveComparison.playedSan}`,
        uci: moveComparison.playedLineUci,
        san: moveComparison.playedLineSan,
      });
    }

    return {
      reply: parts.join(' '),
      source: 'local',
      provider: 'Stockfish lokal',
      evidence: cmpEvidence.length ? cmpEvidence : evidence,
    };
  }

  // 2. Frage nach gegnerischen Drohungen
  if (/(droh|gegner|gefahr|angriff|hängt|ungedeckt|taktik)/.test(q)) {
    const parts: string[] = [];
    try {
      const chess = new Chess(fen);
      const myColor = side === 'white' ? 'w' : 'b';
      if (chess.inCheck()) {
        parts.push(`${sideLabel} steht im Schach und muss zuerst den König retten.`);
      }
      const hanging: string[] = [];
      for (const row of chess.board()) {
        for (const cell of row) {
          if (!cell || cell.color !== myColor || cell.type === 'k') continue;
          if (isHanging(chess, cell.square)) {
            hanging.push(`${PIECE_DE[cell.type]} auf ${cell.square}`);
          }
        }
      }
      if (hanging.length) {
        parts.push(`Achtung auf unzureichend gedeckte Figuren: ${hanging.slice(0, 3).join(', ')}.`);
      } else if (!chess.inCheck()) {
        parts.push(`Aktuell hängt keine eigene Figur direkt für ${sideLabel}.`);
      }
    } catch {
      // ignore parse errors
    }

    parts.push(evalAssessment(top));
    if (top?.san?.length) {
      parts.push(`Am saubersten parierst du mit ${formatSan(top.san[0], 'de')}${detailed ? ` (${toDeLine(top.san, 5)})` : ''}.`);
    }

    return {
      reply: parts.join(' '),
      source: 'local',
      provider: 'Stockfish lokal',
      evidence,
    };
  }

  // 3. Standard: Plan, bester Zug & Stellungseinschätzung
  const parts: string[] = [];
  if (opening) {
    parts.push(`Eröffnung: ${opening}.`);
  }
  parts.push(`${sideLabel} ist am Zug. ${evalAssessment(top)}`);

  if (top?.san?.length) {
    const bestMove = formatSan(top.san[0], 'de');
    if (detailed) {
      parts.push(`Stockfish empfiehlt ${bestMove} mit der Hauptvariante ${toDeLine(top.san, 5)}.`);
      if (second?.san?.length) {
        parts.push(`Als Alternative kommt ${formatSan(second.san[0], 'de')} (${second.scoreText}) in Betracht.`);
      }
    } else {
      parts.push(`Stärkste Idee ist ${bestMove} (${top.scoreText}).`);
    }
  } else {
    parts.push('Starte kurz die Engine-Analyse oder mache einen Zug, damit ich konkrete Varianten zeigen kann.');
  }

  return {
    reply: parts.join(' '),
    source: 'local',
    provider: 'Stockfish lokal',
    evidence,
  };
}

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit, timeoutMs = 4000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('application/json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getTutorStatus(): Promise<TutorStatus> {
  const data = await fetchJsonWithTimeout<Partial<TutorStatus> & { cloudConfigured?: boolean }>(
    '/api/tutor/status', { headers: { Accept: 'application/json' } }, 2500,
  );
  if (data && typeof data.mode === 'string') {
    const mode = data.mode === 'cloud' ? 'cloud' : 'local';
    return {
      available: data.available ?? true,
      mode,
      provider: data.provider,
      model: data.model,
      label: data.provider === 'openai' && data.model
        ? `${data.label ?? 'KI-Tutor · Cloud'} · ${data.model}`
        : data.label ?? (mode === 'cloud' ? 'KI-Tutor · Cloud' : 'Stockfish · lokal'),
    };
  }
  if (data?.cloudConfigured) {
    return { available: true, mode: 'cloud', provider: 'openai', model: data.model, label: `KI-Tutor · Cloud${data.model ? ` · ${data.model}` : ''}` };
  }
  return {
    available: true,
    mode: 'local',
    provider: 'local',
    label: 'Stockfish · lokal',
  };
}

export async function importGameUrl(url: string): Promise<{ pgn: string; source: string; gameId?: string }> {
  const response = await fetch(`/api/import-url?url=${encodeURIComponent(url.trim())}`, {
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.pgn !== 'string' || !data.pgn.trim() || typeof data.source !== 'string') {
    throw new Error(data?.error || 'Die Partie konnte nicht importiert werden.');
  }
  return data;
}

export async function getTutorHistory(sessionKey: string): Promise<TutorMessage[]> {
  // Der Server erwartet den Parameter "session" und liefert "at" statt "createdAt"
  const data = await fetchJsonWithTimeout<{ messages?: (Partial<TutorMessage> & { at?: number; evidence?: unknown })[] }>(
    `/api/tutor/history?session=${encodeURIComponent(sessionKey)}`,
    undefined,
    2500,
  );
  if (data && Array.isArray(data.messages)) {
    return data.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
      .map((m) => ({
        id: String(m.id ?? `${m.at ?? Date.now()}-${m.role}`),
        role: m.role as 'user' | 'assistant',
        text: m.text as string,
        createdAt: Number(m.createdAt ?? m.at ?? Date.now()),
        source: m.source === 'cloud' ? 'cloud' : m.source === 'local' ? 'local' : undefined,
        evidence: Array.isArray(m.evidence) ? (m.evidence as TutorEvidence[]) : [],
      }));
  }
  return [];
}

export async function clearTutorHistory(sessionKey: string): Promise<void> {
  try {
    await fetch(`/api/tutor/history?session=${encodeURIComponent(sessionKey)}`, { method: 'DELETE' });
  } catch {
    // offline/local mode
  }
}

function checkedActions(actions: TutorAction[] | undefined, fen: string): TutorAction[] {
  if (!Array.isArray(actions)) return [];
  // Nach einer Navigation kennt nur der Analysebaum die neue Stellung.
  let board: Chess | undefined;
  for (const action of actions) {
    if (!action || typeof action !== 'object') return [];
    if (action.type === 'navigate') break;
    if (action.type !== 'play_moves') continue;
    try {
      board ??= new Chess(fen);
      for (const san of action.sans) board.move(san, { strict: true });
    } catch {
      // Auch Folgeaktionen könnten sich auf die fehlerhafte Variante beziehen.
      return [];
    }
  }
  return actions;
}

export async function askTutor(payload: TutorAskPayload): Promise<TutorReply> {
  const data = await fetchJsonWithTimeout<Partial<TutorReply> & { text?: string; evidence?: unknown }>(
    '/api/tutor/ask',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Der Server liest die Gesprächs-Kennung aus "session"
      body: JSON.stringify({ ...payload, session: payload.sessionKey }),
    },
    30_000,
  );

  // Der Node-Server antwortet mit "text", ältere Varianten mit "reply"
  const text = typeof data?.text === 'string' ? data.text : typeof data?.reply === 'string' ? data.reply : '';
  // Lokale Antworten formuliert weiterhin der Client (wie bisher); vom Server kommt nur die Cloud-Antwort
  if (data && text.trim() && data.source === 'cloud') {
    return {
      reply: text.trim(),
      source: 'cloud',
      provider: data.provider ?? 'OpenAI',
      actions: checkedActions(data.actions, payload.fen),
      // Klickbare Varianten (mit UCI-Zügen) baut der Client aus den eigenen Engine-Linien
      evidence: Array.isArray(data.evidence) ? (data.evidence as TutorEvidence[]) : buildClientLocalReply(payload).evidence,
    };
  }

  return buildClientLocalReply(payload);
}
