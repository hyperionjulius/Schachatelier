// Deutsche Namen und Erklärungen für die Lichess-Aufgabenthemen.

export interface ThemeInfo {
  name: string;
  desc: string;
  icon: string;
  group: 'motiv' | 'matt' | 'phase' | 'ziel' | 'laenge' | 'speziell';
}

export const THEMES: Record<string, ThemeInfo> = {
  fork: { name: 'Gabel', icon: '🍴', group: 'motiv', desc: 'Eine Figur greift gleichzeitig zwei oder mehr gegnerische Figuren an. Der Gegner kann nur eine retten.' },
  pin: { name: 'Fesselung', icon: '📌', group: 'motiv', desc: 'Eine Figur kann nicht ziehen, ohne eine wertvollere Figur dahinter (oder den König) preiszugeben.' },
  skewer: { name: 'Spieß', icon: '🗡️', group: 'motiv', desc: 'Wie eine umgekehrte Fesselung: Die wertvolle Figur vorne muss weichen, dahinter fällt eine andere.' },
  discoveredAttack: { name: 'Abzugsangriff', icon: '💥', group: 'motiv', desc: 'Eine Figur zieht weg und gibt dadurch die Linie einer anderen Figur frei – zwei Drohungen auf einmal.' },
  discoveredCheck: { name: 'Abzugsschach', icon: '⚡', group: 'motiv', desc: 'Ein Abzug, bei dem die freigelegte Figur Schach gibt. Die ziehende Figur kann dabei fast alles schlagen.' },
  doubleCheck: { name: 'Doppelschach', icon: '✌️', group: 'motiv', desc: 'Zwei Figuren geben gleichzeitig Schach. Der König muss ziehen – blocken oder schlagen hilft nicht.' },
  hangingPiece: { name: 'Hängende Figur', icon: '🎁', group: 'motiv', desc: 'Eine ungedeckte oder unzureichend gedeckte Figur, die man einfach schlagen kann.' },
  trappedPiece: { name: 'Gefangene Figur', icon: '🪤', group: 'motiv', desc: 'Eine Figur hat keine sicheren Felder mehr und geht verloren.' },
  sacrifice: { name: 'Opfer', icon: '🔥', group: 'motiv', desc: 'Material wird bewusst hergegeben, um einen größeren Vorteil zu erzielen.' },
  deflection: { name: 'Ablenkung', icon: '↗️', group: 'motiv', desc: 'Eine Figur wird von einer wichtigen Aufgabe (Deckung, Verteidigung) weggelockt.' },
  attraction: { name: 'Hinlenkung', icon: '🧲', group: 'motiv', desc: 'Eine gegnerische Figur – oft der König – wird auf ein ungünstiges Feld gezwungen.' },
  clearance: { name: 'Räumung', icon: '🧹', group: 'motiv', desc: 'Ein Feld oder eine Linie wird mit Tempo geräumt, damit eine andere Figur sie nutzen kann.' },
  interference: { name: 'Unterbrechung', icon: '🚧', group: 'motiv', desc: 'Eine Figur wird zwischen zwei gegnerische Figuren gestellt und trennt ihre Verbindung.' },
  intermezzo: { name: 'Zwischenzug', icon: '⏸️', group: 'motiv', desc: 'Statt des erwarteten Zuges kommt zuerst eine stärkere Drohung dazwischen.' },
  capturingDefender: { name: 'Verteidiger schlagen', icon: '🛡️', group: 'motiv', desc: 'Die Figur, die etwas Wichtiges deckt, wird geschlagen.' },
  xRayAttack: { name: 'Röntgenangriff', icon: '🩻', group: 'motiv', desc: 'Eine Figur wirkt durch eine andere Figur hindurch auf ein Feld.' },
  quietMove: { name: 'Stiller Zug', icon: '🤫', group: 'motiv', desc: 'Ein Zug ohne Schach oder Schlagen, der trotzdem eine unabwehrbare Drohung aufstellt.' },
  defensiveMove: { name: 'Verteidigung', icon: '🧱', group: 'motiv', desc: 'Der einzige Zug, der Materialverlust oder Schlimmeres verhindert.' },
  zugzwang: { name: 'Zugzwang', icon: '⏳', group: 'motiv', desc: 'Der Gegner muss ziehen – und jeder Zug verschlechtert seine Stellung.' },
  advancedPawn: { name: 'Vorgerückter Bauer', icon: '♟️', group: 'motiv', desc: 'Ein weit vorgerückter Bauer steht kurz vor der Umwandlung und entscheidet die Partie.' },
  promotion: { name: 'Umwandlung', icon: '👑', group: 'motiv', desc: 'Ein Bauer erreicht die letzte Reihe und wird zur Dame (oder anderen Figur).' },
  underPromotion: { name: 'Unterverwandlung', icon: '🐴', group: 'speziell', desc: 'Umwandlung in Springer, Läufer oder Turm statt in eine Dame.' },
  enPassant: { name: 'En passant', icon: '👻', group: 'speziell', desc: 'Die besondere Bauernschlag-Regel im Vorbeigehen.' },
  castling: { name: 'Rochade', icon: '🏰', group: 'speziell', desc: 'Die Rochade ist hier der Schlüsselzug.' },
  exposedKing: { name: 'Offener König', icon: '🎯', group: 'motiv', desc: 'Ein schlecht geschützter König wird zum Angriffsziel.' },
  kingsideAttack: { name: 'Königsangriff', icon: '⚔️', group: 'motiv', desc: 'Angriff auf den kurz rochierten König.' },
  queensideAttack: { name: 'Damenflügelangriff', icon: '🏹', group: 'motiv', desc: 'Angriff auf den lang rochierten König.' },
  attackingF2F7: { name: 'Angriff auf f2/f7', icon: '🎯', group: 'motiv', desc: 'Der schwächste Punkt in der Anfangsstellung – nur vom König gedeckt.' },
  mate: { name: 'Matt', icon: '♚', group: 'matt', desc: 'Setze den gegnerischen König matt.' },
  mateIn1: { name: 'Matt in 1', icon: '1️⃣', group: 'matt', desc: 'Finde den sofortigen Mattzug.' },
  mateIn2: { name: 'Matt in 2', icon: '2️⃣', group: 'matt', desc: 'Matt in zwei Zügen – erst vorbereiten, dann zuschlagen.' },
  mateIn3: { name: 'Matt in 3', icon: '3️⃣', group: 'matt', desc: 'Matt in drei Zügen. Rechne die Antworten genau durch.' },
  mateIn4: { name: 'Matt in 4', icon: '4️⃣', group: 'matt', desc: 'Lange Mattkombinationen für Fortgeschrittene.' },
  mateIn5: { name: 'Matt in 5+', icon: '5️⃣', group: 'matt', desc: 'Sehr lange, forcierte Mattführungen.' },
  backRankMate: { name: 'Grundreihenmatt', icon: '🧱', group: 'matt', desc: 'Der König ist auf der Grundreihe von eigenen Bauern eingesperrt.' },
  smotheredMate: { name: 'Ersticktes Matt', icon: '🐴', group: 'matt', desc: 'Ein Springer setzt einen König matt, der von eigenen Figuren eingeschlossen ist.' },
  arabianMate: { name: 'Arabisches Matt', icon: '🏜️', group: 'matt', desc: 'Turm und Springer arbeiten in der Ecke zusammen.' },
  anastasiaMate: { name: 'Anastasias Matt', icon: '👸', group: 'matt', desc: 'Springer und Turm (oder Dame) fangen den König am Rand.' },
  bodenMate: { name: 'Bodens Matt', icon: '✖️', group: 'matt', desc: 'Zwei Läufer auf sich kreuzenden Diagonalen setzen matt.' },
  doubleBishopMate: { name: 'Läuferpaar-Matt', icon: '♗', group: 'matt', desc: 'Zwei Läufer auf benachbarten Diagonalen setzen matt.' },
  dovetailMate: { name: 'Schwalbenschwanz', icon: '🕊️', group: 'matt', desc: 'Die Dame setzt diagonal matt, die Fluchtfelder sind von eigenen Figuren blockiert.' },
  hookMate: { name: 'Hakenmatt', icon: '🪝', group: 'matt', desc: 'Turm, Springer und Bauer bilden einen Haken um den König.' },
  epauletteMate: { name: 'Epaulettenmatt', icon: '🎖️', group: 'matt', desc: 'Zwei eigene Figuren neben dem König nehmen ihm die Fluchtfelder wie Schulterklappen.' },
  operaMate: { name: 'Opernmatt', icon: '🎭', group: 'matt', desc: 'Turm und Läufer – berühmt aus Morphys Partie in der Pariser Oper.' },
  pillsburysMate: { name: 'Pillsburys Matt', icon: '🎩', group: 'matt', desc: 'Turm und Läufer setzen den König in der Ecke matt.' },
  morphysMate: { name: 'Morphys Matt', icon: '🎩', group: 'matt', desc: 'Läufer und Turm gegen den König in der Ecke.' },
  swallowstailMate: { name: 'Schwalbenschwanz-Matt', icon: '🐦', group: 'matt', desc: 'Die Dame setzt frontal matt, die Fluchtfelder sind blockiert.' },
  cornerMate: { name: 'Eckmatt', icon: '📐', group: 'matt', desc: 'Der König wird in der Ecke eingeschlossen und matt gesetzt.' },
  killBoxMate: { name: 'Killbox-Matt', icon: '📦', group: 'matt', desc: 'Turm und Dame bilden eine Box um den König.' },
  triangleMate: { name: 'Dreiecksmatt', icon: '🔺', group: 'matt', desc: 'Dame und Turm bilden ein Dreieck um den König.' },
  vukovicMate: { name: 'Vuković-Matt', icon: '🔗', group: 'matt', desc: 'Turm und Springer, gestützt von einer weiteren Figur.' },
  balestraMate: { name: 'Balestra-Matt', icon: '🏹', group: 'matt', desc: 'Läufer gibt Matt, die Dame deckt die Fluchtfelder.' },
  blindSwineMate: { name: 'Blinde Schweine', icon: '🐷', group: 'matt', desc: 'Zwei Türme auf der 7. Reihe setzen matt.' },
  opening: { name: 'Eröffnung', icon: '📖', group: 'phase', desc: 'Taktik direkt aus der Eröffnungsphase.' },
  middlegame: { name: 'Mittelspiel', icon: '⚔️', group: 'phase', desc: 'Taktik im Mittelspiel.' },
  endgame: { name: 'Endspiel', icon: '🏁', group: 'phase', desc: 'Taktik im Endspiel.' },
  pawnEndgame: { name: 'Bauernendspiel', icon: '♙', group: 'phase', desc: 'Nur Könige und Bauern – jedes Tempo zählt.' },
  rookEndgame: { name: 'Turmendspiel', icon: '♖', group: 'phase', desc: 'Die häufigsten Endspiele der Praxis.' },
  bishopEndgame: { name: 'Läuferendspiel', icon: '♗', group: 'phase', desc: 'Endspiele mit Läufern und Bauern.' },
  knightEndgame: { name: 'Springerendspiel', icon: '♘', group: 'phase', desc: 'Endspiele mit Springern und Bauern.' },
  queenEndgame: { name: 'Damenendspiel', icon: '♕', group: 'phase', desc: 'Endspiele mit Damen und Bauern.' },
  queenRookEndgame: { name: 'Dame & Turm', icon: '♕', group: 'phase', desc: 'Endspiele mit Damen und Türmen.' },
  crushing: { name: 'Vernichtend', icon: '💪', group: 'ziel', desc: 'Finde den Zug, der einen entscheidenden Vorteil bringt.' },
  advantage: { name: 'Vorteil', icon: '📈', group: 'ziel', desc: 'Erziele einen klaren Vorteil.' },
  equality: { name: 'Ausgleich', icon: '⚖️', group: 'ziel', desc: 'Rette dich aus einer schlechteren Stellung.' },
  oneMove: { name: 'Einzüger', icon: '☝️', group: 'laenge', desc: 'Nur ein Zug ist zu finden.' },
  short: { name: 'Kurz', icon: '🔹', group: 'laenge', desc: 'Zwei Züge tief.' },
  long: { name: 'Lang', icon: '🔷', group: 'laenge', desc: 'Drei Züge tief.' },
  veryLong: { name: 'Sehr lang', icon: '💠', group: 'laenge', desc: 'Vier oder mehr Züge tief.' },
  master: { name: 'Meisterpartien', icon: '🎓', group: 'speziell', desc: 'Aus Partien von Titelträgern.' },
  masterVsMaster: { name: 'Meister gegen Meister', icon: '🏆', group: 'speziell', desc: 'Aus Partien zwischen zwei Titelträgern.' },
  superGM: { name: 'Super-GM', icon: '🌟', group: 'speziell', desc: 'Aus Partien der Weltspitze.' },
  collinearMove: { name: 'Linienzug', icon: '📏', group: 'speziell', desc: 'Ein Zug entlang derselben Linie.' },
};

export function themeName(t: string): string {
  return THEMES[t]?.name ?? t;
}

/** Themen, die im Trainingsplan als „Motiv“ zählen */
export const CORE_THEMES = [
  'fork', 'pin', 'skewer', 'discoveredAttack', 'hangingPiece', 'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'deflection',
  'attraction', 'sacrifice', 'trappedPiece', 'intermezzo', 'quietMove', 'defensiveMove', 'doubleCheck', 'clearance',
  'promotion', 'advancedPawn', 'zugzwang', 'exposedKing', 'kingsideAttack', 'smotheredMate', 'capturingDefender', 'interference', 'xRayAttack',
  'pawnEndgame', 'rookEndgame', 'attackingF2F7',
];
