import { Chess } from 'chess.js';
import { getEngine, lineToCp, type EngineLine } from './engine';
import { loadOpenings } from './openings';
import { moveToUci } from './chess';

export interface Bot {
  id: string;
  name: string;
  elo: number;
  emoji: string;
  color: string;
  title: string;
  bio: string;
  style: 'balanced' | 'aggressive' | 'solid' | 'tricky';
  book?: string[]; // bevorzugte Eröffnungszüge (SAN-Folgen)
  greet: string[];
  win: string[]; // Bot gewinnt
  lose: string[]; // Bot verliert
  onBlunder: string[]; // Nutzer patzt
  onGood: string[]; // Nutzer spielt stark
}

export const BOTS: Bot[] = [
  {
    id: 'pip', name: 'Pip', elo: 250, emoji: '🐣', color: '#f4d35e', title: 'Frisch geschlüpft', style: 'balanced',
    bio: 'Pip hat gerade erst gelernt, wie die Figuren ziehen. Perfekt für deine allerersten Partien.',
    greet: ['Hallo! Wie zieht nochmal das Pferdchen?', 'Ich freu mich so auf unsere Partie!'],
    win: ['Huch, hab ich gewonnen? 🐣'], lose: ['Gut gespielt! Ich lerne noch.'],
    onBlunder: ['Oh, darf ich das nehmen?'], onGood: ['Wow, wie hast du das gesehen?'],
  },
  {
    id: 'emma', name: 'Emma', elo: 500, emoji: '🌻', color: '#f9a03f', title: 'Schulschach-AG', style: 'balanced',
    book: ['e4 e5 Nf3 Nc6 Bc4'],
    bio: 'Emma spielt seit ein paar Monaten in der Schach-AG. Sie kennt die Regeln, übersieht aber noch einiges.',
    greet: ['Hi! Ich hab letzte Woche meine erste Partie in der AG gewonnen!'],
    win: ['Juhu! Das erzähl ich morgen in der AG!'], lose: ['Mist! Nächstes Mal pass ich besser auf.'],
    onBlunder: ['Danke für das Geschenk 🎁'], onGood: ['Uff, das war gut.'],
  },
  {
    id: 'bruno', name: 'Bruno', elo: 750, emoji: '🐻', color: '#a0703f', title: 'Gemütlicher Tauscher', style: 'solid',
    book: ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'd4 d5 Nf3 Nf6 e3'],
    bio: 'Bruno mag es ruhig. Er tauscht gerne Figuren und wartet auf deine Fehler.',
    greet: ['Na, Lust auf eine gemütliche Partie?'],
    win: ['Brumm. Gemütlich gewonnen.'], lose: ['Brumm… du bist zu schnell für mich.'],
    onBlunder: ['Brumm, das nehm ich gerne.'], onGood: ['Hm, starker Zug.'],
  },
  {
    id: 'lina', name: 'Lina', elo: 950, emoji: '🦊', color: '#e8590c', title: 'Listige Taktikerin', style: 'tricky',
    book: ['e4 e5 Nf3 Nc6 Bc4 Nd4', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5'],
    bio: 'Lina liebt Fallen und Gabeln. Wer nicht aufpasst, verliert schnell eine Figur.',
    greet: ['Pass gut auf deine Figuren auf … 🦊'],
    win: ['Hehe, in die Falle getappt!'], lose: ['Du hast meine Tricks durchschaut. Respekt!'],
    onBlunder: ['Hehe, das hab ich gesehen!'], onGood: ['Oh, du kennst den Trick?'],
  },
  {
    id: 'kurt', name: 'Opa Kurt', elo: 1150, emoji: '🎩', color: '#868e96', title: 'Parkbank-Legende', style: 'solid',
    book: ['d4 d5 Bf4', 'd4 Nf6 Bf4', 'e4 e6 d4 d5'],
    bio: 'Kurt spielt seit 60 Jahren im Stadtpark. Er schwört auf das Londoner System und gute Bauernstrukturen.',
    greet: ['Setz dich, Kind. Das Londoner System hat mich noch nie im Stich gelassen.'],
    win: ['So haben wir das früher gemacht.'], lose: ['Donnerwetter! Aus dir wird noch was.'],
    onBlunder: ['Tja, die Jugend …'], onGood: ['Das hätte von mir sein können.'],
  },
  {
    id: 'mila', name: 'Mila', elo: 1350, emoji: '🦉', color: '#5c7cfa', title: 'Vereinsspielerin', style: 'balanced',
    book: ['e4 e6 d4 d5', 'd4 d5 c4 e6', 'e4 c6 d4 d5'],
    bio: 'Mila spielt in der Kreisliga. Solide Eröffnungen, klare Pläne – und sie bestraft lockere Züge.',
    greet: ['Viel Erfolg! Ich spiele heute Französisch, glaube ich.'],
    win: ['Gute Partie! Schau dir die Analyse an.'], lose: ['Glückwunsch, sauber gespielt!'],
    onBlunder: ['Hm, das war wohl nicht geplant?'], onGood: ['Starker Zug!'],
  },
  {
    id: 'viktor', name: 'Viktor', elo: 1550, emoji: '🐺', color: '#c92a2a', title: 'Der Angreifer', style: 'aggressive',
    book: ['e4 e5 f4', 'e4 c5 Nc3', 'e4 e5 Nf3 Nc6 d4 exd4 Bc4'],
    bio: 'Viktor kennt nur eine Richtung: nach vorne. Gambits, Opfer, Königsangriff.',
    greet: ['Ich hoffe, dein König hat sich warm angezogen. 🐺'],
    win: ['Angriff ist die beste Verteidigung!'], lose: ['Du hast meinem Angriff standgehalten. Beeindruckend.'],
    onBlunder: ['Jetzt rollt der Angriff!'], onGood: ['Gute Verteidigung …'],
  },
  {
    id: 'sofia', name: 'Sofia', elo: 1750, emoji: '⚡', color: '#f08c00', title: 'Blitz-Queen', style: 'tricky',
    book: ['e4 d5 exd5 Qxd5', 'd4 Nf6 c4 g6', 'e4 c5 Nf3 d6'],
    bio: 'Sofia spielt tausende Online-Blitzpartien. Schnelle Taktik, gefährliche Eröffnungen.',
    greet: ['Ready? Lass uns loslegen ⚡'],
    win: ['GG! Zu langsam 😉'], lose: ['GG WP! Revanche?'],
    onBlunder: ['Ooops 😬'], onGood: ['Nice move!'],
  },
  {
    id: 'ritter', name: 'Dr. Ritter', elo: 1950, emoji: '🎓', color: '#1971c2', title: 'Positionsspieler', style: 'solid',
    book: ['d4 d5 c4 e6 Nc3 Nf6', 'e4 c6', 'c4 e5', 'd4 Nf6 c4 e6'],
    bio: 'Der pensionierte Mathematiker spielt wie ein Uhrwerk: kleine Vorteile sammeln, dann langsam erdrücken.',
    greet: ['Guten Tag. Mögen die besseren Bauernstrukturen gewinnen.'],
    win: ['Eine instruktive Partie. Studieren Sie das Endspiel.'], lose: ['Exzellent gespielt. Meine Hochachtung.'],
    onBlunder: ['Das schwächt Ihre Struktur nachhaltig.'], onGood: ['Ein sehr präziser Zug.'],
  },
  {
    id: 'magda', name: 'Magda', elo: 2150, emoji: '🐉', color: '#2b8a3e', title: 'Drachenbändigerin', style: 'aggressive',
    book: ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', 'd4 Nf6 c4 g6 Nc3 Bg7'],
    bio: 'FIDE-Meisterin mit einer Vorliebe für Sizilianischen Drachen und Königsindisch. Kompromisslos.',
    greet: ['Kein Remis heute. Möge der Drache erwachen. 🐉'],
    win: ['Der Drache hat gesprochen.'], lose: ['Unglaublich. Du hast den Drachen gezähmt!'],
    onBlunder: ['Das bestraft der Drache.'], onGood: ['Ernsthafter Zug.'],
  },
  {
    id: 'kaiser', name: 'Kaiser', elo: 2400, emoji: '👑', color: '#ae3ec9', title: 'Internationaler Meister', style: 'balanced',
    book: ['e4 e5 Nf3 Nc6 Bb5', 'd4 d5 c4', 'Nf3 Nf6 c4'],
    bio: 'Universalspieler mit enzyklopädischem Eröffnungswissen. Ein Sieg gegen ihn ist ein echter Meilenstein.',
    greet: ['Zeig mir, was du kannst.'],
    win: ['Lehrreich, nicht wahr?'], lose: ['Chapeau. Das war Meisterniveau.'],
    onBlunder: ['Ein Fehler, den ich nicht verzeihe.'], onGood: ['Präzise.'],
  },
  {
    id: 'orakel', name: 'Das Orakel', elo: 2750, emoji: '🔮', color: '#7048e8', title: 'Großmeister-Niveau', style: 'balanced',
    bio: 'Niemand weiß, wer hinter dem Orakel steckt. Es sieht alles – fast alles.',
    greet: ['Ich habe diese Partie bereits gesehen.'],
    win: ['Wie vorhergesagt.'], lose: ['Das … hatte ich nicht vorhergesehen.'],
    onBlunder: ['Das Schicksal ist besiegelt.'], onGood: ['Interessant.'],
  },
  {
    id: 'stockfish', name: 'Stockfish', elo: 3200, emoji: '🤖', color: '#495057', title: 'Volle Stärke', style: 'balanced',
    bio: 'Die stärkste Schach-Engine der Welt in voller Stärke. Gewinnen ist praktisch unmöglich – aber lehrreich.',
    greet: ['bestmove e2e4'],
    win: ['1-0. Wie erwartet.'], lose: ['Fehler im System. Neustart erforderlich.'],
    onBlunder: ['Eval: −∞'], onGood: ['Eval stabil.'],
  },
];

export const COACH_BOT = (elo: number): Bot => ({
  id: 'coach', name: 'Coach Theo', elo, emoji: '🎯', color: '#81c35a', title: 'Passt sich dir an', style: 'balanced',
  bio: 'Theo spielt immer genau auf deinem aktuellen Niveau – und wird mit dir stärker. Ideal zum Trainieren.',
  greet: ['Lass uns spielen! Ich passe mich deinem Niveau an.', 'Konzentriert bleiben – und nach der Partie schauen wir gemeinsam drüber.'],
  win: ['Gute Partie! In der Analyse siehst du, wo es gekippt ist.'], lose: ['Stark! Ich ziehe mein Niveau etwas an.'],
  onBlunder: ['Hm, schau nochmal genau hin …'], onGood: ['Sehr guter Zug!'],
});

export function botById(id: string, playElo: number): Bot {
  if (id === 'coach') return COACH_BOT(playElo);
  if (id.startsWith('custom-')) {
    const elo = +id.slice(7) || 1200;
    return { ...COACH_BOT(elo), id, name: `Bot ${elo}`, emoji: '⚙️', color: '#868e96', title: 'Eigene Stärke', bio: 'Selbst eingestellte Spielstärke.' };
  }
  return BOTS.find((b) => b.id === id) ?? BOTS[3];
}

const rnd = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export const say = (lines: string[]) => rnd(lines);

/** Eröffnungsbuch: eigene Buchzüge des Bots, sonst bekannte Varianten aus der ECO-Datenbank */
async function bookMove(history: string[], bot: Bot, extraBook?: string[][]): Promise<string | null> {
  const ply = history.length;
  if (extraBook?.length) {
    const cands = extraBook.filter((l) => l.length > ply && history.every((s, i) => l[i] === s)).map((l) => l[ply]);
    if (cands.length) return rnd(cands);
  }
  if (bot.book) {
    const cands = bot.book.map((b) => b.split(' ')).filter((l) => l.length > ply && history.every((s, i) => l[i] === s)).map((l) => l[ply]);
    if (cands.length) return rnd(cands);
  }
  // Schwache Bots verlassen das Buch früh, starke spielen länger Theorie
  const maxPly = bot.elo < 600 ? 2 : bot.elo < 1000 ? 5 : bot.elo < 1600 ? 8 : 12;
  if (ply >= maxPly) return null;
  const { root } = await loadOpenings();
  let node = root;
  for (const s of history) {
    const next = node.children.get(s);
    if (!next) return null;
    node = next;
  }
  const kids = [...node.children.values()];
  if (!kids.length) return null;
  // Gewichtung nach „Popularität“ (Anzahl benannter Fortsetzungen)
  const total = kids.reduce((n, k) => n + k.count ** 1.5, 0);
  let r = Math.random() * total;
  for (const k of kids) {
    r -= k.count ** 1.5;
    if (r <= 0) return k.san;
  }
  return kids[0].san;
}

/**
 * Wählt einen Bot-Zug. Unter ~1500 Elo wird Stockfish per MultiPV gezielt geschwächt
 * (menschenähnliche Ungenauigkeiten statt Zufallszügen), darüber per UCI_Elo.
 */
export async function chooseBotMove(fen: string, history: string[], bot: Bot, extraBook?: string[][], noBook = false): Promise<string> {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (!legal.length) return '';

  const book = noBook ? null : await bookMove(history, bot, extraBook);
  if (book) {
    try {
      const m = new Chess(fen).move(book);
      return moveToUci(m);
    } catch {
      /* Buchzug passt nicht zur Stellung */
    }
  }

  const engine = getEngine('bot');
  const elo = bot.elo;
  if (elo >= 3000) {
    const r = await engine.search(fen, { movetime: 1200 });
    return r.bestmove || moveToUci(legal[0]);
  }
  if (elo >= 1500) {
    const r = await engine.search(fen, { elo, movetime: elo > 2400 ? 900 : 600 });
    return r.bestmove || moveToUci(legal[0]);
  }

  // Niedrige Stufen: grober Zufall + gewichtete Auswahl aus den besten Kandidaten
  const blunderChance = Math.max(0.01, 0.32 - elo / 4200);
  if (Math.random() < blunderChance) {
    // „menschlicher“ Patzer: bevorzugt Schlagzüge und Entwicklungszüge
    const captures = legal.filter((m) => m.captured);
    const pool = captures.length && Math.random() < 0.5 ? captures : legal;
    return moveToUci(rnd(pool));
  }
  const depth = Math.max(1, Math.min(10, Math.round(1 + elo / 180)));
  const r = await engine.search(fen, { depth, multipv: Math.min(6, legal.length) });
  if (!r.lines.length) return r.bestmove || moveToUci(legal[0]);
  const white = chess.turn() === 'w';
  const scored = r.lines.filter((l) => l.pv.length).map((l: EngineLine) => ({ uci: l.pv[0], cp: (white ? 1 : -1) * lineToCp(l) }));
  const best = Math.max(...scored.map((s) => s.cp));
  const temp = Math.max(12, 260 - elo * 0.17); // höhere Temperatur = mehr Ungenauigkeit
  const weights = scored.map((s) => Math.exp(-(best - Math.min(best, s.cp)) / temp));
  const sum = weights.reduce((a, b) => a + b, 0);
  let x = Math.random() * sum;
  for (let i = 0; i < scored.length; i++) {
    x -= weights[i];
    if (x <= 0) return scored[i].uci;
  }
  return scored[0].uci;
}
