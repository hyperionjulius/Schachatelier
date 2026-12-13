import { addMove, makeTree, positionAt } from '../chess/model.mjs';

export const OPENINGS = {
  italian: { name: 'Italienische Partie', notation: '1. e4 e5 2. Sf3 Sc6 3. Lc4', lines: [
    { name: 'Giuoco Piano', weight: 55, moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4' },
    { name: 'Zweispringerspiel', weight: 35, moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 O-O d6' },
    { name: 'Ungarische Verteidigung', weight: 10, moves: 'e4 e5 Nf3 Nc6 Bc4 Be7 d4 d6 O-O Nf6' },
    { name: 'Giuoco Pianissimo', weight: 0, moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 O-O d6 c3 O-O' },
    { name: 'Evans-Gambit', weight: 0, moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O' },
    { name: 'Fegatello', weight: 0, moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6' },
    { name: 'Zweispringerspiel · Hauptvariante', weight: 0, moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6' },
    { name: 'Italienisch · Zentrumsvorstoß', weight: 0, moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Nc3 Nxe4' },
  ] },
  ponziani: { name: 'Ponziani-Eröffnung', notation: '1. e4 e5 2. Sf3 Sc6 3. c3', lines: [
    { name:'Ponziani · Zentrumsangriff', weight:45, moves:'e4 e5 Nf3 Nc6 c3 d5 Qa4 f6 Bb5 Nge7' },
    { name:'Ponziani · Springerangriff', weight:40, moves:'e4 e5 Nf3 Nc6 c3 Nf6 d4 Nxe4 d5 Ne7' },
    { name:'Ponziani · Sge7', weight:15, moves:'e4 e5 Nf3 Nc6 c3 Nge7 d4 Ng6 d5 Nb8' },
  ] },
  spanish: { name: 'Spanische Partie', notation: '1. e4 e5 2. Sf3 Sc6 3. Lb5', lines: [
    { name: 'Morphy-Verteidigung', weight: 70, moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7' },
    { name: 'Berliner Verteidigung', weight: 30, moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6' },
  ] },
  sicilian: { name: 'Sizilianische Verteidigung', notation: '1. e4 c5 2. Sf3', lines: [
    { name: 'Najdorf', weight: 55, moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6' },
    { name: 'Klassisch', weight: 45, moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6' },
  ] },
  queens: { name: 'Damengambit', notation: '1. d4 d5 2. c4', lines: [
    { name: 'Abgelehnt', weight: 65, moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7' },
    { name: 'Angenommen', weight: 35, moves: 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6' },
  ] },
  french: { name: 'Französisch', notation: '1. e4 e6 2. d4 d5', lines: [
    { name: 'Vorstoßvariante', weight: 60, moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6' },
    { name: 'Abtauschvariante', weight: 40, moves: 'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6' },
  ] },
};

export const DEFAULT_SETTINGS = {
  opening: 'italian', side: 'w', elo: 1400, plies: 10, minutes: 0, help: true, tutor: true,
  depth: 14, engineTime: 450, limit: 'time', threads: 2, hash: 32, multiPv: 3, wdl: false,
  blind: false, blindPlies: 5, answerMix: 'book', weights: {}, mix: { theory: 55, tactics: 25, practice: 20 },
  reviewFrequency: 'normal', boardTheme: 'sage', notation: 'de', showEval: true, showArrows: true,
  showTutor: true, showMoves: true, workspaceFocus: 'balanced', tutorProvider: 'chatgpt', tutorDetail: 'brief',
  voiceProvider: 'stockfish', moveVolume: 42, moveHaptics: true, speak: false,
};

export function openingChoices(opening, chess, settings) {
  const spec = OPENINGS[opening];
  if (!spec || chess.history().length >= settings.plies) return [];
  const history = chess.history();
  const next = new Map();
  const legal = chess.moves({ verbose: true });
  for (const line of spec.lines) {
    if (settings.line && settings.line !== line.name) continue;
    const san = line.moves.split(' ');
    if (!history.every((played, index) => played === san[index]) || san.length <= history.length) continue;
    const move = legal.find(candidate => candidate.san === san[history.length]);
    const weight = settings.line ? 1 : Number(settings.weights?.[line.name] ?? line.weight);
    if (!move || !Number.isFinite(weight) || weight <= 0) continue;
    const uci = move.from + move.to + (move.promotion || '');
    next.set(uci, (next.get(uci) || 0) + weight);
  }
  return [...next].map(([uci, weight]) => ({ uci, weight }));
}

export function pickWeighted(choices, random = Math.random) {
  if (!choices.length) return null;
  let value = random() * choices.reduce((sum, item) => sum + item.weight, 0);
  return choices.find(item => (value -= item.weight) < 0)?.uci ?? choices.at(-1).uci;
}

export function buildLine(sequence) {
  let tree = makeTree(), cursor = 0;
  for (const san of sequence.split(' ')) ({ tree, cursor } = addMove(tree, cursor, san));
  return { tree, cursor, fen: positionAt(tree, cursor).fen() };
}

export function schedule(previous, outcome, frequency, now = Date.now()) {
  const nextBox = outcome === 'independent' ? Math.min((previous?.box || 0) + 1, 7) : 0;
  const multiplier = frequency === 'intensive' ? 0.5 : frequency === 'relaxed' ? 1.8 : 1;
  const intervalHours = [0.2, 24, 48, 96, 168, 336, 672, 1344][nextBox] * multiplier;
  return { box: nextBox, due: now + Math.round(intervalHours * 3_600_000) };
}

export function plannedModes(settings, count = 8) {
  const weights = [
    { uci: 'train', weight: Number(settings.mix?.theory) || 0 },
    { uci: 'puzzle', weight: Number(settings.mix?.tactics) || 0 },
    { uci: 'play', weight: Number(settings.mix?.practice) || 0 },
  ].filter(item => item.weight > 0);
  if (!weights.length) return ['train'];
  return Array.from({ length: count }, () => pickWeighted(weights));
}

export const STARTER_PUZZLES = [
  {
    "id": "00sHx",
    "originalFen": "q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17",
    "moves": "e8d7 a2e6 d7d8 f7f8",
    "rating": 1760,
    "themes": [
      "mate",
      "mateIn2",
      "middlegame",
      "short"
    ],
    "openings": [
      "Italian_Game",
      "Italian_Game_Classical_Variation"
    ],
    "link": "https://lichess.org/yyznGmXs/black#34"
  },
  {
    "id": "00sJ9",
    "originalFen": "r3r1k1/p4ppp/2p2n2/1p6/3P1qb1/2NQR3/PPB2PP1/R1B3K1 w - - 5 18",
    "moves": "e3g3 e8e1 g1h2 e1c1 a1c1 f4h6 h2g1 h6c1",
    "rating": 2671,
    "themes": [
      "advantage",
      "attraction",
      "fork",
      "middlegame",
      "sacrifice",
      "veryLong"
    ],
    "openings": [
      "French_Defense",
      "French_Defense_Exchange_Variation"
    ],
    "link": "https://lichess.org/gyFeQsOE#35"
  },
  {
    "id": "00sJb",
    "originalFen": "Q1b2r1k/p2np2p/5bp1/q7/5P2/4B3/PPP3PP/2KR1B1R w - - 1 17",
    "moves": "d1d7 a5e1 d7d1 e1e3 c1b1 e3b6",
    "rating": 2235,
    "themes": [
      "advantage",
      "fork",
      "long"
    ],
    "openings": [
      "Sicilian_Defense",
      "Sicilian_Defense_Dragon_Variation"
    ],
    "link": "https://lichess.org/kiuvTFoE#33"
  },
  {
    "id": "00sO1",
    "originalFen": "1k1r4/pp3pp1/2p1p3/4b3/P3n1P1/8/KPP2PN1/3rBR1R b - - 2 31",
    "moves": "b8c7 e1a5 b7b6 f1d1",
    "rating": 998,
    "themes": [
      "advantage",
      "discoveredAttack",
      "master",
      "middlegame",
      "short"
    ],
    "openings": [],
    "link": "https://lichess.org/vsfFkG0s/black#62"
  }
];
