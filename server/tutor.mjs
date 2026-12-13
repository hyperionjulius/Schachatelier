const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const CLOUD_TIMEOUT_MS = 18_000;

function normalizeMoveToken(token) {
  if (typeof token !== 'string') return '';
  return token.trim().replace(/[+#!?]+$/g, '');
}

function formatOpeningName(opening) {
  if (!opening) return '';
  if (typeof opening === 'string') return opening.trim();
  if (typeof opening === 'object') {
    const parts = [opening.eco, opening.name].filter(Boolean);
    return parts.join(' ').trim();
  }
  return '';
}

function describeScore(line) {
  if (!line) return 'ausgeglichen';
  if (typeof line.mate === 'number' && line.mate !== 0) {
    return line.mate > 0 ? `Matt in ${line.mate} für Weiß` : `Matt in ${Math.abs(line.mate)} für Schwarz`;
  }
  if (typeof line.cp === 'number') {
    const abs = Math.abs(line.cp);
    if (abs < 35) return `ausgeglichen (${line.scoreText || '0.0'})`;
    const side = line.cp > 0 ? 'Weiß' : 'Schwarz';
    if (abs < 120) return `leichter Vorteil für ${side} (${line.scoreText || ''})`.trim();
    if (abs < 280) return `klarer Vorteil für ${side} (${line.scoreText || ''})`.trim();
    return `entscheidender Vorteil für ${side} (${line.scoreText || ''})`.trim();
  }
  return line.scoreText ? `Bewertung ${line.scoreText}` : 'ausgeglichen';
}

function truncateClean(text, maxLen) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastStop = Math.max(sliced.lastIndexOf('. '), sliced.lastIndexOf('! '), sliced.lastIndexOf('? '));
  if (lastStop > maxLen * 0.55) {
    return sliced.slice(0, lastStop + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim() + '…';
}

export function buildEvidence({ lines = [], opening = null, moveComparison = null } = {}) {
  const safeLines = Array.isArray(lines) ? lines : [];
  const top = safeLines[0] || null;
  const bestSan = top?.san?.[0] || top?.uci?.[0] || null;
  return {
    bestMove: bestSan,
    scoreText: top?.scoreText || null,
    topLineSan: Array.isArray(top?.san) ? top.san.slice(0, 6) : [],
    alternativeMoves: safeLines.slice(1, 3).map((l) => l?.san?.[0] || l?.uci?.[0]).filter(Boolean),
    opening: formatOpeningName(opening) || null,
    moveComparison: moveComparison || null,
  };
}

export function buildLocalReply({ fen = '', question = '', lines = [], opening = null, moveComparison = null, style = 'brief' } = {}) {
  const safeLines = Array.isArray(lines) ? lines.filter((l) => l && (Array.isArray(l.san) || Array.isArray(l.uci))) : [];
  const isDetailed = style === 'detailed';
  const openingLabel = formatOpeningName(opening);

  if (safeLines.length === 0 && !moveComparison) {
    return 'Für diese Stellung liegen noch keine Stockfish-Varianten vor. Starte kurz die Analyse, dann kann ich konkrete Züge erklären.';
  }

  const top = safeLines[0] || null;
  const second = safeLines[1] || null;
  const bestMove = moveComparison?.bestSan || top?.san?.[0] || top?.uci?.[0] || '';
  const topLine = Array.isArray(top?.san) && top.san.length > 0 ? top.san.slice(0, isDetailed ? 6 : 3).join(' ') : '';
  const scoreSummary = describeScore(top);
  const qLower = String(question || '').toLowerCase();

  if (!isDetailed) {
    const sentences = [];
    if (moveComparison && moveComparison.playedSan) {
      const verdict = moveComparison.verdict ? `${moveComparison.verdict}` : 'ungenau';
      const lossPart = typeof moveComparison.lossCp === 'number' && moveComparison.lossCp > 0 ? ` (−${(moveComparison.lossCp / 100).toFixed(1)})` : '';
      const bestPart = bestMove && bestMove !== moveComparison.playedSan ? ` Besser war ${bestMove}` : '';
      const ideaPart = moveComparison.betterIdea ? `: ${moveComparison.betterIdea}` : moveComparison.consequence ? ` (${moveComparison.consequence})` : '';
      sentences.push(`${moveComparison.playedSan} ist ${verdict}${lossPart}.${bestPart}${ideaPart}.`.replace(/\.\./g, '.'));
    } else if (bestMove) {
      const scorePart = top?.scoreText ? ` (${top.scoreText})` : '';
      sentences.push(`Stockfish empfiehlt ${bestMove}${scorePart} – ${scoreSummary}.`);
    }

    if (sentences.length < 2) {
      if (qLower.includes('plan') || qLower.includes('idee')) {
        if (topLine) {
          sentences.push(`Hauptvariante: ${topLine}.`);
        }
      } else if (topLine && top.san && top.san.length > 1) {
        sentences.push(`Folgezug-Idee: ${topLine}.`);
      } else if (second?.san?.[0]) {
        sentences.push(`Alternative: ${second.san[0]}${second.scoreText ? ` (${second.scoreText})` : ''}.`);
      } else if (openingLabel) {
        sentences.push(`Eröffnung: ${openingLabel}.`);
      }
    }

    return truncateClean(sentences.slice(0, 2).join(' '), 240);
  }

  // Detailed style (up to ~600 chars)
  const parts = [];
  if (openingLabel) {
    parts.push(`Eröffnung: ${openingLabel}.`);
  }

  if (moveComparison && moveComparison.playedSan) {
    const verdict = moveComparison.verdict || 'ungenau';
    const loss = typeof moveComparison.lossCp === 'number' && moveComparison.lossCp > 0 ? ` (Verlust ${(moveComparison.lossCp / 100).toFixed(1)} Bauern)` : '';
    parts.push(`Zugvergleich: ${moveComparison.playedSan} war ${verdict}${loss}.`);
    if (moveComparison.consequence) {
      parts.push(`Folge: ${moveComparison.consequence}.`);
    }
    if (moveComparison.bestSan && moveComparison.bestSan !== moveComparison.playedSan) {
      const idea = moveComparison.betterIdea ? ` – ${moveComparison.betterIdea}` : '';
      parts.push(`Stärker war ${moveComparison.bestSan}${idea}.`);
    }
  } else if (bestMove) {
    parts.push(`Empfehlung: ${bestMove} (${scoreSummary}).`);
  }

  if (topLine) {
    parts.push(`Hauptvariante: ${topLine}.`);
  }

  if (second?.san?.length) {
    const altLine = second.san.slice(0, 4).join(' ');
    parts.push(`Alternative: ${altLine}${second.scoreText ? ` (${second.scoreText})` : ''}.`);
  }

  if (!moveComparison && fen) {
    const sideToMove = fen.split(' ')[1] === 'b' ? 'Schwarz' : 'Weiß';
    parts.push(`Plan für ${sideToMove}: Figuren aktiv halten und die taktische Hauptvariante genau prüfen.`);
  }

  return truncateClean(parts.join(' ').replace(/\.\./g, '.'), 600);
}

export function collectAllowedMoves({ lines = [], moveComparison = null } = {}) {
  const allowed = new Set();
  if (Array.isArray(lines)) {
    for (const line of lines) {
      if (!line) continue;
      for (const list of [line.uci, line.san]) {
        if (!Array.isArray(list)) continue;
        for (const move of list) {
          const norm = normalizeMoveToken(move);
          if (norm) allowed.add(norm);
        }
      }
    }
  }
  if (moveComparison) {
    for (const m of [moveComparison.playedSan, moveComparison.bestSan]) {
      const norm = normalizeMoveToken(m);
      if (norm) allowed.add(norm);
    }
  }
  return allowed;
}

export function validateCloudReply(parsed, allowedMoves) {
  if (!parsed || typeof parsed !== 'object') return false;
  if (typeof parsed.text !== 'string' || parsed.text.trim().length === 0) return false;

  if (parsed.citedMoves !== undefined) {
    if (!Array.isArray(parsed.citedMoves)) return false;
    for (const move of parsed.citedMoves) {
      const norm = normalizeMoveToken(move);
      if (!norm || !allowedMoves.has(norm)) {
        return false;
      }
    }
  }

  // Also guard against explicit UCI moves in text that are not in engine lines
  const uciMatches = parsed.text.match(/\b[a-h][1-8][a-h][1-8][qrbn]?\b/g) || [];
  for (const uci of uciMatches) {
    if (!allowedMoves.has(uci)) {
      return false;
    }
  }

  return true;
}

function extractJsonObject(raw) {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1] : trimmed;
  return JSON.parse(candidate);
}

export async function askTutor({
  fen = '',
  question = '',
  lines = [],
  opening = null,
  moveComparison = null,
  style = 'brief',
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const evidence = buildEvidence({ lines, opening, moveComparison });
  const localText = buildLocalReply({ fen, question, lines, opening, moveComparison, style });

  const apiKey = env?.OPENAI_API_KEY ? String(env.OPENAI_API_KEY).trim() : '';
  if (!apiKey) {
    return { text: localText, source: 'local', evidence, notice: null };
  }

  const baseUrl = String(env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = String(env.OPENAI_MODEL || DEFAULT_MODEL);
  const maxChars = style === 'detailed' ? 600 : 240;

  const systemPrompt = [
    'Du bist ein präziser deutscher Schachtrainer im Schachatelier.',
    'Begründe deine Antwort AUSSCHLIESSLICH mit den gelieferten Stockfish-Varianten und dem optionalen Zugvergleich.',
    'Erfinde niemals Züge, die nicht in den gelieferten Engine-Daten stehen.',
    style === 'detailed'
      ? `Antworte ausführlich mit Plan und Variante, maximal ${maxChars} Zeichen.`
      : `Antworte sehr knapp in maximal 2 Sätzen und höchstens ${maxChars} Zeichen.`,
    'Gib ausschließlich gültiges JSON im Format {"text": "...", "citedMoves": ["..."]} zurück. Liste alle erwähnten Schachzüge (SAN oder UCI) in citedMoves auf.',
  ].join(' ');

  const userPayload = {
    fen,
    question: question || 'Erkläre den besten Zug in dieser Stellung.',
    opening: formatOpeningName(opening) || null,
    moveComparison,
    lines: Array.isArray(lines) ? lines.slice(0, 3) : [],
    style,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);

  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(userPayload) },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        text: localText,
        source: 'local',
        evidence,
        notice: `Cloud-Tutor antwortete mit HTTP ${response.status} – lokale Stockfish-Auswertung verwendet.`,
      };
    }

    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content;
    const parsed = extractJsonObject(content);
    const allowedMoves = collectAllowedMoves({ lines, moveComparison });

    if (!validateCloudReply(parsed, allowedMoves)) {
      return {
        text: localText,
        source: 'local',
        evidence,
        notice: 'KI-Antwort verworfen (nicht durch Engine-Analyse belegte Züge) – lokale Stockfish-Auswertung verwendet.',
      };
    }

    return {
      text: truncateClean(parsed.text, maxChars),
      source: 'cloud',
      evidence,
      notice: null,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      text: localText,
      source: 'local',
      evidence,
      notice: isTimeout
        ? 'Cloud-Tutor Zeitüberschreitung – lokale Stockfish-Auswertung verwendet.'
        : 'Cloud-Tutor nicht erreichbar – lokale Stockfish-Auswertung verwendet.',
    };
  } finally {
    clearTimeout(timer);
  }
}
