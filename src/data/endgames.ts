export type EndgameGoal = 'mate' | 'promote' | 'hold' | 'win';

export interface EndgameLesson {
  id: string;
  name: string;
  category: 'Grundmatts' | 'Bauernendspiele' | 'Turmendspiele' | 'Damenendspiele';
  level: 1 | 2 | 3 | 4;
  fen: string;
  goal: EndgameGoal;
  maxMoves: number;
  icon: string;
  desc: string;
  tips: string[];
}

export const ENDGAMES: EndgameLesson[] = [
  {
    id: 'kq-k', name: 'Damenmatt', category: 'Grundmatts', level: 1, icon: '♕', goal: 'mate', maxMoves: 20,
    fen: '8/8/8/4k3/8/8/8/4K2Q w - - 0 1',
    desc: 'König und Dame gegen König. Drücke den gegnerischen König mit der Dame an den Rand – und hole dann deinen König zur Unterstützung.',
    tips: ['Die Dame hält Abstand wie ein Springer (Springerzug-Abstand) und verkleinert die „Box“ des Königs.', 'Achtung Patt! Lass dem gegnerischen König immer mindestens ein Feld, solange du nicht mattsetzt.', 'Steht der König am Rand, kommt dein König heran – dann folgt das Matt.'],
  },
  {
    id: 'kr-k', name: 'Turmmatt', category: 'Grundmatts', level: 1, icon: '♖', goal: 'mate', maxMoves: 32,
    fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1',
    desc: 'König und Turm gegen König – das wichtigste Grundmatt. Der Turm schneidet den König ab, dein König drückt ihn zurück.',
    tips: ['Der Turm bildet eine „Wand“, die der König nicht überschreiten darf.', 'Bringe deinen König in Opposition (gegenüber, ein Feld dazwischen) – dann gibt der Turm Schach.', 'Wird der Turm angegriffen, ziehe ihn ans andere Ende seiner Linie.'],
  },
  {
    id: 'krr-k', name: 'Treppenmatt', category: 'Grundmatts', level: 1, icon: '🪜', goal: 'mate', maxMoves: 12,
    fen: '8/8/4k3/8/8/8/8/R3K2R w - - 0 1',
    desc: 'Zwei Türme gegen König. Die Türme schieben den König abwechselnd Reihe für Reihe an den Rand – wie eine Treppe.',
    tips: ['Ein Turm sperrt eine Reihe, der andere gibt Schach auf der nächsten.', 'Kommt der König einem Turm zu nahe, ziehe den Turm weit weg auf die andere Seite.'],
  },
  {
    id: 'kbb-k', name: 'Läuferpaar-Matt', category: 'Grundmatts', level: 3, icon: '♗', goal: 'mate', maxMoves: 40,
    fen: '8/8/4k3/8/8/8/8/2B1KB2 w - - 0 1',
    desc: 'Zwei Läufer gegen König. Die Läufer bilden nebeneinander eine diagonale Barriere. Der König muss in eine Ecke getrieben werden.',
    tips: ['Stelle die Läufer nebeneinander – zusammen kontrollieren sie eine breite Diagonale.', 'Dein König muss aktiv mithelfen.', 'Matt geht nur in der Ecke.'],
  },
  {
    id: 'kbn-k', name: 'Läufer & Springer', category: 'Grundmatts', level: 4, icon: '🧠', goal: 'mate', maxMoves: 50,
    fen: '8/8/3k4/8/8/8/8/1N2KB2 w - - 0 1',
    desc: 'Das schwierigste Grundmatt: Matt ist nur in einer Ecke mit der Farbe deines Läufers möglich. Selbst Meister müssen das üben!',
    tips: ['Treibe den König zuerst an den Rand, dann in die „richtige“ Ecke (Farbe des Läufers).', 'Merke dir das W-Manöver des Springers (Delétang-Methode).', 'Du hast 50 Züge – danach ist es remis.'],
  },
  {
    id: 'opposition', name: 'König vor dem Bauern', category: 'Bauernendspiele', level: 1, icon: '♙', goal: 'promote', maxMoves: 12,
    fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1',
    desc: 'Dein König steht vor dem Bauern auf der 6. Reihe – diese Stellung ist immer gewonnen. Bringe den Bauern sicher zur Dame.',
    tips: ['Opposition: Stehen sich die Könige mit einem Feld Abstand gegenüber, muss der am Zug Befindliche weichen.', 'Gehe mit dem König seitlich vorbei, um den Bauern zu eskortieren.', 'Vorsicht vor Patt, wenn der Bauer die 7. Reihe erreicht.'],
  },
  {
    id: 'square', name: 'Die Quadratregel', category: 'Bauernendspiele', level: 1, icon: '⬛', goal: 'hold', maxMoves: 15,
    fen: '8/8/8/8/1P6/5k2/8/K7 b - - 0 1',
    desc: 'Du spielst Schwarz. Fange den weißen Bauern, bevor er zur Dame wird! Gelingt es deinem König, ins „Quadrat“ des Bauern zu kommen, holt er ihn ein.',
    tips: ['Zeichne gedanklich ein Quadrat vom Bauern bis zur Umwandlungsreihe.', 'Ist dein König darin (oder kann er es betreten), erreicht er den Bauern rechtzeitig.', 'Halte remis für 15 Züge oder schlage den Bauern.'],
  },
  {
    id: 'breakthrough', name: 'Bauerndurchbruch', category: 'Bauernendspiele', level: 2, icon: '💥', goal: 'promote', maxMoves: 8,
    fen: '7k/ppp5/8/PPP5/8/8/8/7K w - - 0 1',
    desc: 'Drei gegen drei Bauern, die Könige sind weit weg. Mit einem cleveren Opfer bricht ein weißer Bauer durch!',
    tips: ['Der mittlere Bauer macht den Anfang.', 'Nach dem ersten Opfer folgt ein zweites auf der anderen Seite.'],
  },
  {
    id: 'lucena', name: 'Lucena-Stellung', category: 'Turmendspiele', level: 3, icon: '🌉', goal: 'promote', maxMoves: 15,
    fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1',
    desc: 'Die wichtigste Gewinnstellung im Turmendspiel. Dein König steht vor dem eigenen Bauern und ist eingesperrt. Die Lösung heißt: „Brückenbau“.',
    tips: ['Vertreibe zuerst den gegnerischen König mit einem Turmschach von der Seite.', 'Stelle den Turm auf die 4. Reihe – er wird später zur „Brücke“ gegen Schachgebote.', 'Dann läuft der König heraus; kommen Schachs, blockt der Turm.'],
  },
  {
    id: 'philidor', name: 'Philidor-Stellung', category: 'Turmendspiele', level: 3, icon: '🛡️', goal: 'hold', maxMoves: 20,
    fen: '4k3/R7/7r/3KP3/8/8/8/8 b - - 0 1',
    desc: 'Du spielst Schwarz und hast einen Bauern weniger. Mit der Philidor-Verteidigung hältst du sicher remis.',
    tips: ['Halte deinen Turm auf der 6. Reihe – so kommt der weiße König nicht nach vorne.', 'Erst wenn der Bauer auf die 6. Reihe zieht, geht dein Turm auf die 1. Reihe und gibt Schach von hinten.', 'Dein König bleibt vor dem Bauern.'],
  },
  {
    id: 'q-vs-p', name: 'Dame gegen Bauer', category: 'Damenendspiele', level: 2, icon: '👑', goal: 'win', maxMoves: 30,
    fen: '8/8/Q7/K7/8/8/3pk3/8 w - - 0 1',
    desc: 'Der schwarze Bauer steht kurz vor der Umwandlung. Mit Schachs und Fesselungen zwingst du den König vor den Bauern – und gewinnst Zeit für deinen König.',
    tips: ['Gib Schach oder fessele, bis der König vor seinen Bauern ziehen muss.', 'Jedes Mal, wenn der König den Bauern blockiert, kommt dein König einen Schritt näher.', 'Ziel: Bauer schlagen und mattsetzen.'],
  },
];
