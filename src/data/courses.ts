import type { Course } from '../lib/types';

// Notation: SAN-Züge, Kommentare in {geschweiften Klammern} beziehen sich auf den Zug davor.
// Ein Kommentar vor dem ersten Zug ist die Einleitung der Linie.

export const COURSES: Course[] = [
  // ───────────────────────────── Weiß ─────────────────────────────
  {
    id: 'grundlagen',
    name: 'Eröffnungs-Grundlagen',
    side: 'white',
    level: 1,
    eco: 'C50',
    emoji: '🌱',
    color: '#81c35a',
    tagline: 'Die drei goldenen Regeln – und die Fallen, die jeder kennen muss.',
    description:
      'Bevor man Varianten auswendig lernt, muss man verstehen, worum es in der Eröffnung geht: das Zentrum kontrollieren, Figuren entwickeln, den König in Sicherheit bringen. In diesem Kurs lernst du diese Prinzipien an echten Zugfolgen – und dazu die klassischen Fallen, mit denen man Gegner schon nach wenigen Zügen überrumpelt.',
    ideas: [
      'Zentrum: Bauern und Figuren auf e4, d4, e5, d5 bestimmen das Spiel.',
      'Entwicklung: Erst Springer, dann Läufer – nicht dieselbe Figur zweimal ziehen.',
      'Rochade früh: Der König gehört nicht ins Zentrum.',
      'Dame nicht zu früh herausbringen – sie wird sonst mit Tempo gejagt.',
      'f7 (bzw. f2) ist am Anfang der schwächste Punkt: nur vom König gedeckt.',
    ],
    puzzleTag: 'Italian_Game',
    lines: [
      {
        id: 'prinzipien',
        name: 'Zentrum, Entwicklung, Rochade',
        pgn: `{Eine Musterpartie für die drei goldenen Regeln.} e4 {Ein Bauer ins Zentrum – und gleichzeitig werden Dame und Läufer f1 befreit.} e5 Nf3 {Entwicklung mit Angriff: Der Springer greift e5 an.} Nc6 {Schwarz deckt e5 und entwickelt ebenfalls.} Bc4 {Der Läufer zielt auf f7 – den schwächsten Punkt im schwarzen Lager.} Bc5 c3 {Bereitet d4 vor, um das Zentrum noch weiter zu besetzen.} Nf6 d3 {Ruhig und solide: e4 ist gedeckt.} d6 O-O {Der König ist sicher, der Turm kommt ins Spiel. Alle drei Regeln erfüllt!} O-O`,
      },
      {
        id: 'legal',
        name: 'Seekadettenmatt (Legal)',
        pgn: `{Eine der berühmtesten Fallen der Schachgeschichte – über 250 Jahre alt.} e4 e5 Nf3 d6 Bc4 Bg4 {Schwarz fesselt den Springer an die Dame.} Nc3 g6 {Ein schwacher Zug. Jetzt schlägt die Falle zu.} Nxe5 {Scheinbar ein grober Fehler – Weiß gibt die Dame!} Bxd1 {Schwarz nimmt gierig die Dame …} Bxf7+ {… und läuft ins Matt.} Ke7 Nd5# {Matt mit drei Leichtfiguren! Merke: Eine Fesselung an die Dame ist keine echte Fesselung.}`,
      },
      {
        id: 'fegatello',
        name: 'Fegatello-Angriff',
        pgn: `{Wenn Schwarz im Zweispringerspiel ungenau spielt, wird f7 zum Ziel.} e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 {Doppelangriff auf f7 mit Springer und Läufer.} d5 {Der einzig gute Zug: Schwarz blockiert die Läuferdiagonale.} exd5 Nxd5 {Natürlich, aber ein Fehler! Besser ist 5…Sa5.} Nxf7 {Das Opfer! Weiß reißt den König heraus.} Kxf7 Qf3+ {Die Dame greift den König und den Springer d5 gleichzeitig an.} Ke6 {Der König muss den Springer decken – und steht mitten auf dem Brett.} Nc3 {Weiß greift d5 ein drittes Mal an. Der schwarze König wird gejagt – in der Praxis gewinnt Weiß sehr oft.}`,
      },
      {
        id: 'blackburne',
        name: 'Blackburne-Falle vermeiden',
        pgn: `{Schwarz stellt eine hinterlistige Falle. Lerne, wie man sie entschärft.} e4 e5 Nf3 Nc6 Bc4 Nd4 {Der Springer lädt ein, e5 zu schlagen. Nach 4.Sxe5? Dg5! droht Matt und Material.} Nxd4 {Ruhig tauschen statt gierig nehmen.} exd4 c3 {Weiß öffnet das Zentrum und steht klar besser – Schwarz hat zweimal mit demselben Springer gezogen und ihn dann getauscht.}`,
      },
      {
        id: 'elefant',
        name: 'Elefantenfalle umgehen',
        pgn: `{Im Damengambit wartet eine berühmte Falle auf ungeduldige Spieler.} d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 {Jetzt sieht Sxd5 aus, als gewinne es einen Bauern – doch nach 6…Sxd5! 7.Lxd8 Lb4+ verliert Weiß eine Figur.} e3 {Der richtige Zug: ruhig entwickeln. Der d5-Bauer läuft nicht weg.}`,
      },
    ],
  },
  {
    id: 'italienisch',
    name: 'Italienische Partie',
    side: 'white',
    level: 1,
    eco: 'C50–C54',
    emoji: '🇮🇹',
    color: '#4ea1f3',
    tagline: 'Klassisch, logisch, gefährlich – das perfekte erste Repertoire.',
    description:
      'Die Italienische Partie (1.e4 e5 2.Sf3 Sc6 3.Lc4) ist eine der ältesten Eröffnungen überhaupt und wird bis heute von Weltmeistern gespielt. Weiß entwickelt schnell, zielt mit dem Läufer auf f7 und baut mit c3 und d4 (oder d3) ein starkes Zentrum. Du lernst die ruhige Hauptvariante, die scharfe c3-d4-Idee und wie du gegen das Zweispringerspiel reagierst.',
    ideas: [
      'Der Läufer auf c4 übt Druck auf f7 aus.',
      'Mit c3 bereitet Weiß d4 vor – oder spielt ruhig d3 (Giuoco Pianissimo).',
      'Typisches Manöver: Sb1–d2–f1–g3 für den Königsangriff.',
      'Gegen 3…Sf6 (Zweispringerspiel) ist 4.d3 solide, 4.Sg5 scharf.',
    ],
    puzzleTag: 'Italian_Game',
    lines: [
      {
        id: 'pianissimo',
        name: 'Giuoco Pianissimo – Hauptplan',
        pgn: `{Die moderne Hauptvariante: langsamer Aufbau, langfristiger Druck.} e4 e5 Nf3 Nc6 Bc4 Bc5 c3 {Bereitet d4 vor und gibt dem Läufer c4 einen Rückzug nach b3/c2.} Nf6 d3 {Die ruhige Version: Weiß deckt e4 und hält alles flexibel.} d6 O-O O-O Re1 {Der Turm unterstützt e4 und bereitet d4 vor.} a6 Bb3 {Ein vorbeugender Rückzug – nach …Sa5 wäre der Läufer sonst angegriffen.} Ba7 h3 {Verhindert …Lg4 mit Fesselung des Springers.} h6 Nbd2 Re8 Nf1 {Das klassische Springermanöver Richtung g3 – und weiter nach f5 oder h5.} Be6 Ng3 {Weiß steht harmonisch und kann am Königsflügel aktiv werden.}`,
      },
      {
        id: 'piano-d4',
        name: 'Giuoco Piano mit c3 & d4',
        pgn: `{Die direkte Variante: Weiß greift sofort im Zentrum an.} e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 {Weiß baut ein großes Bauernzentrum.} exd4 cxd4 Bb4+ {Schwarz löst die Spannung mit Tempo.} Bd2 Bxd2+ Nbxd2 d5 {Schwarz muss im Zentrum zurückschlagen, sonst überrollt ihn e5.} exd5 Nxd5 Qb3 {Druck auf d5 und b7.} Nce7 O-O O-O Rfe1 {Weiß hat einen isolierten d-Bauern, aber aktive Figuren – typisches Spiel um Initiative.} c6`,
      },
      {
        id: 'zweispringer-d3',
        name: 'Zweispringerspiel: 4.d3',
        pgn: `{Gegen 3…Sf6 wählt Weiß die solide Antwort.} e4 e5 Nf3 Nc6 Bc4 Nf6 d3 {e4 ist gedeckt, die Struktur ähnelt dem Pianissimo.} Be7 O-O O-O Re1 d6 c3 Na5 {Schwarz will den starken Läufer tauschen.} Bb5 {Der Läufer weicht aus und bleibt aktiv.} a6 Ba4 b5 Bc2 {Der Läufer steht auf c2 sicher und zielt weiter auf den Königsflügel.} c5 Nbd2 {Weiß folgt dem bekannten Plan Sd2–f1–g3.}`,
      },
      {
        id: 'zweispringer-sg5',
        name: 'Zweispringerspiel: 4.Sg5',
        pgn: `{Die scharfe Antwort: Weiß greift f7 sofort an.} e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 {Die beste Verteidigung: Schwarz opfert einen Bauern für schnelle Entwicklung.} Bb5+ c6 dxc6 bxc6 Be2 {Der Läufer zieht sich zurück. Weiß hat einen Mehrbauern, Schwarz aktives Spiel.} h6 Nf3 e4 Ne5 Bd6 d4 {Weiß stabilisiert den Springer auf e5. Ein komplexer Kampf: Bauer gegen Initiative.}`,
      },
      {
        id: 'fegatello-it',
        name: 'Wenn Schwarz 5…Sxd5 spielt',
        pgn: `{Nach 5…Sxd5? bestraft Weiß die Ungenauigkeit sofort.} e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 d4 {Der Lolli-Angriff – objektiv noch stärker als das Opfer auf f7. Weiß öffnet das Zentrum, während der schwarze König noch dort steht.} exd4 O-O {Schnell rochieren, dann folgt Te1 mit Druck auf der e-Linie.} Be7 Nxf7 {Jetzt passt das Opfer: Der König wird ins Freie gezogen.} Kxf7 Qf3+ Ke6 Re1+ {Alle weißen Figuren greifen an. Schwarz steht vor großen Problemen.}`,
      },
      {
        id: 'evans',
        name: 'Evans-Gambit',
        pgn: `{Ein Bauernopfer für Tempo und Zentrum – Lieblingswaffe der Romantiker und von Kasparow.} e4 e5 Nf3 Nc6 Bc4 Bc5 b4 {Weiß bietet den b-Bauern an, um mit c3 und d4 Zeit zu gewinnen.} Bxb4 {Das Gambit annehmen ist am häufigsten.} c3 {Mit Tempo: Der Läufer muss wieder ziehen.} Ba5 d4 {Jetzt rollt das Zentrum.} exd4 O-O {Weiß rochiert zuerst und holt den Bauern mit cxd4 später zurück. Der Entwicklungsvorsprung ist das eigentliche Kapital.}`,
      },
      {
        id: 'ungarisch',
        name: 'Gegen die Ungarische Verteidigung (3…Le7)',
        pgn: `{Schwarz vermeidet alle Theorie und spielt passiv.} e4 e5 Nf3 Nc6 Bc4 Be7 {Solide, aber zurückhaltend: Der Läufer deckt nur.} d4 {Weiß nutzt die Passivität und greift sofort im Zentrum an.} d6 {Schwarz hält e5.} O-O Nf6 Re1 {Der Turm deckt e4. Weiß hat mehr Raum und freieres Spiel.}`,
      },
      {
        id: 'moeller',
        name: 'Zentrumsvorstoß: Möller-Angriff',
        pgn: `{Die schärfste Version von c3 und d4: Weiß opfert für schnellen Angriff.} e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Nc3 {Statt Ld2 gibt Weiß den e-Bauern.} Nxe4 O-O {Entwicklung geht vor Material.} Bxc3 d5 {Der Möller-Angriff: Der Bauer jagt den Springer c6 und öffnet die e-Linie.} Bf6 Re1 Ne7 Rxe4 {Weiß holt eine Figur zurück, der Turm steht aktiv.} d6 Bg5 Bxg5 Nxg5 {Weiß hat starken Druck gegen den König im Zentrum – Schwarz muss genau verteidigen.}`,
      },
    ],
  },
  {
    id: 'ponziani',
    name: 'Ponziani-Eröffnung',
    side: 'white',
    level: 2,
    eco: 'C44',
    emoji: '🏛️',
    color: '#c2884a',
    tagline: 'Eine seltene Waffe mit c3 – wenig Theorie beim Gegner, klare Ideen für dich.',
    description:
      'Die Ponziani-Eröffnung (1.e4 e5 2.Sf3 Sc6 3.c3) bereitet sofort d4 vor und baut ein großes Bauernzentrum. Sie ist seltener als Italienisch oder Spanisch, deshalb kennen viele Gegner die Antworten nicht genau. Du lernst die drei wichtigsten schwarzen Antworten: den Gegenstoß 3…d5, den Springerangriff 3…Sf6 und das ruhige 3…Sge7.',
    ideas: [
      'c3 bereitet d4 vor – Weiß will ein Bauernzentrum aus e4 und d4.',
      'Gegen …d5 bringt Da4 die Dame mit Fesselung des Springers c6 ins Spiel.',
      'Nach …Sf6 und …Sxe4 vertreibt d4–d5 den Springer c6 mit Tempo.',
      'Der Springer b1 hat das Feld c3 nicht – er kommt oft über d2.',
    ],
    puzzleTag: 'Ponziani_Opening',
    lines: [
      {
        id: 'zentrumsangriff',
        name: 'Gegen 3…d5: Zentrumsangriff mit Da4',
        pgn: `{Schwarz kontert sofort im Zentrum.} e4 e5 Nf3 Nc6 c3 d5 {Der aktivste Versuch.} Qa4 {Die Dame fesselt den Springer c6 und greift e5 indirekt an.} f6 {Schwarz deckt e5 mit dem Bauern.} Bb5 {Erhöht den Druck auf c6.} Nge7 exd5 Qxd5 d4 {Weiß öffnet das Zentrum, während Schwarz noch nicht rochiert hat.}`,
      },
      {
        id: 'springerangriff',
        name: 'Gegen 3…Sf6: Springerangriff',
        pgn: `{Schwarz greift e4 an und nimmt den Bauern.} e4 e5 Nf3 Nc6 c3 Nf6 d4 {Weiß opfert e4 vorübergehend.} Nxe4 d5 {Der Springer c6 wird mit Tempo vertrieben.} Ne7 Nxe5 {Weiß holt den Bauern zurück und steht im Zentrum aktiv.}`,
      },
      {
        id: 'sge7',
        name: 'Gegen 3…Sge7: Raumvorteil',
        pgn: `{Ein ruhiger Aufbau: Schwarz will …d5 vorbereiten.} e4 e5 Nf3 Nc6 c3 Nge7 d4 Ng6 {Der Springer deckt e5.} d5 {Raumgewinn mit Tempo.} Nb8 {Der Springer muss zurück.} h4 {Weiß droht h5 und vertreibt auch den zweiten Springer – Schwarz hat viel Zeit verloren.}`,
      },
    ],
  },
  {
    id: 'london',
    name: 'Londoner System',
    side: 'white',
    level: 1,
    eco: 'D02, A46',
    emoji: '🏰',
    color: '#26c2a3',
    tagline: 'Ein Aufbau gegen (fast) alles – wenig Theorie, klare Pläne.',
    description:
      'Das Londoner System ist ein Aufbau statt einer festen Variante: d4, Lf4, e3, Sf3, c3, Ld3, Sbd2 – und das nahezu unabhängig davon, was Schwarz spielt. Du lernst die typischen Pläne, die wichtigsten Gegenstrategien von Schwarz und wie du sie neutralisierst. Ideal, wenn du schnell eine verlässliche Eröffnung mit Weiß willst.',
    ideas: [
      'Der Läufer kommt nach f4, bevor e3 gespielt wird.',
      'Die Bauernpyramide c3–d4–e3 ist sehr stabil.',
      'Auf …Ld6 antwortet Weiß meist mit Lg3 – und behält das Läuferpaar-Gleichgewicht.',
      'Gegen …c5 und …Db6 ist Db3 die klassische Antwort.',
      'Angriffsidee: Se5, f4 und Df3/h4 gegen die kurze Rochade.',
    ],
    puzzleTag: 'Queens_Pawn_Game',
    lines: [
      {
        id: 'gegen-d5-e6',
        name: 'Gegen …d5 und …e6',
        pgn: `{Der Normalfall: Schwarz spielt solide wie im Damengambit.} d4 d5 Bf4 {Der Läufer kommt sofort heraus – bevor e3 ihn einsperrt.} Nf6 e3 e6 Nf3 c5 {Schwarz greift das Zentrum an.} c3 {Die Pyramide c3–d4–e3 hält.} Nc6 Nbd2 Bd6 {Schwarz bietet den Läufertausch an.} Bg3 {Weiß weicht nicht aus, sondern deckt: Nach Lxg3 hxg3 öffnet sich die h-Linie für den Turm!} O-O Bd3 b6 O-O Bb7 Ne5 {Ein Springer auf e5 ist der Stolz des Londoners – gestützt von d4, oft gefolgt von f4.}`,
      },
      {
        id: 'gegen-db6',
        name: 'Gegen …c5 und …Db6',
        pgn: `{Die gefährlichste Antwort: Schwarz greift sofort b2 an.} d4 d5 Bf4 c5 e3 Nc6 c3 Qb6 {Der Bauer b2 ist angegriffen – der Läufer f4 fehlt bei der Verteidigung.} Qb3 {Die beste Antwort: Damentausch anbieten. Nach …Dxb3 axb3 hat Weiß eine offene a-Linie.} c4 {Schwarz weicht dem Tausch aus und gewinnt Raum.} Qc2 Bf5 Qc1 {Ein ungewöhnlicher, aber bekannter Rückzug: Die Dame deckt b2 und bleibt sicher.} e6 Nf3 Nf6 Nbd2 Be7 Be2 {Weiß ist sicher entwickelt und plant später b3 oder e4.}`,
      },
      {
        id: 'gegen-koenigsindisch',
        name: 'Gegen den Königsindischen Aufbau',
        pgn: `{Schwarz fianchettiert den Läufer nach g7.} d4 Nf6 Bf4 g6 Nf3 Bg7 e3 d6 h3 {Ein wichtiger kleiner Zug: Der Läufer f4 bekommt ein Rückzugsfeld auf h2, wenn Schwarz …Sh5 oder …e5 spielt.} O-O Be2 c5 c3 Nc6 O-O Qb6 Qb3 {Wieder die bewährte Antwort auf …Db6.}`,
      },
      {
        id: 'gegen-ld6',
        name: 'Gegen frühes …Ld6',
        pgn: `{Schwarz versucht, den starken Läufer f4 sofort abzutauschen.} d4 Nf6 Bf4 d5 e3 e6 Nf3 Bd6 Bg3 {Standard: Auf Lxg3 folgt hxg3 mit halboffener h-Linie.} O-O Bd3 c5 c3 Nc6 Nbd2 {Der typische Londoner Aufbau steht. Plan: Se5, f4 oder Df3 mit Angriff.}`,
      },
    ],
  },
  {
    id: 'damengambit',
    name: 'Damengambit',
    side: 'white',
    level: 2,
    eco: 'D06–D63',
    emoji: '👑',
    color: '#f4b740',
    tagline: 'Die Königsklasse unter den d4-Eröffnungen.',
    description:
      'Mit 1.d4 d5 2.c4 bietet Weiß einen Flügelbauern an, um das Zentrum zu erobern. Echt geopfert wird aber nichts: Nimmt Schwarz, holt sich Weiß den Bauern meist bequem zurück. Du lernst die wichtigsten Antworten – Abgelehntes Damengambit, Abtauschvariante mit Minoritätsangriff, Angenommenes Damengambit, Slawisch und das Albin-Gegengambit inklusive der berühmten Lasker-Falle.',
    ideas: [
      'c4 greift d5 an und will Schwarz das Zentrum streitig machen.',
      'Lg5 fesselt den Springer f6, der d5 verteidigt.',
      'In der Abtauschvariante ist der Minoritätsangriff (b4–b5) der Hauptplan.',
      'Nimmt Schwarz auf c4, holt Weiß den Bauern meist mit e3 und Lxc4 zurück.',
    ],
    puzzleTag: 'Queens_Gambit',
    lines: [
      {
        id: 'orthodox',
        name: 'Abgelehnt – Orthodoxe Verteidigung',
        pgn: `{Die klassische Hauptvariante.} d4 d5 c4 e6 {Schwarz hält d5 fest – das Abgelehnte Damengambit.} Nc3 Nf6 Bg5 {Fesselt den Verteidiger von d5.} Be7 e3 O-O Nf3 Nbd7 Rc1 {Der Turm geht auf die c-Linie, die sich bald öffnen wird.} c6 Bd3 dxc4 Bxc4 {Weiß gewinnt ein Tempo, Schwarz bekommt Raum zum Befreien.} Nd5 {Capablancas Befreiungsmanöver: Figurentausch gegen Raumnachteil.} Bxe7 Qxe7 O-O Nxc3 Rxc3 e5 {Schwarz befreit sein Spiel.} Qc2 {Weiß hält die Spannung und steht aktiver.}`,
      },
      {
        id: 'abtausch',
        name: 'Abtauschvariante & Minoritätsangriff',
        pgn: `{Weiß klärt die Struktur früh und spielt mit einem klaren Plan.} d4 d5 c4 e6 Nc3 Nf6 cxd5 {Die Abtauschvariante: eine feste Bauernstruktur, die sogenannte Karlsbader Struktur.} exd5 Bg5 c6 e3 Be7 Bd3 Nbd7 Qc2 {Verhindert …Sf6-e4 bzw. …Lf5.} O-O Nf3 Re8 O-O Nf8 Rab1 {Der Minoritätsangriff beginnt: b4–b5 greift die schwarze Bauernkette an und schafft Schwächen auf c6.}`,
      },
      {
        id: 'angenommen',
        name: 'Angenommenes Damengambit',
        pgn: `{Schwarz nimmt den Bauern – Weiß holt ihn ruhig zurück.} d4 d5 c4 dxc4 {Schwarz gibt das Zentrum auf, um schnell zu entwickeln.} Nf3 {Verhindert …e5.} Nf6 e3 {Öffnet den Läufer f1 – c4 fällt gleich.} e6 Bxc4 c5 O-O a6 Qe2 {Bereitet Td1 und das Zentrum (e4) vor.} b5 Bb3 Bb7 Rd1 Nbd7 Nc3 {Weiß hat leichten Raumvorteil und ein aktives Zentrum.}`,
      },
      {
        id: 'slawisch',
        name: 'Slawisch (2…c6)',
        pgn: `{Schwarz deckt d5 mit dem c-Bauern und behält den Läufer c8 frei.} d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 {Verhindert …b5, mit dem Schwarz den Mehrbauern halten würde.} Bf5 e3 e6 Bxc4 {Der Bauer ist zurückgewonnen.} Bb4 O-O O-O Qe2 {Die Hauptvariante. Weiß plant e4, Schwarz kontrolliert das Feld e4.}`,
      },
      {
        id: 'albin',
        name: 'Albin-Gegengambit',
        pgn: `{Ein scharfes Gegengambit – mit einer bekannten Falle für Weiß.} d4 d5 c4 e5 dxe5 d4 {Der d-Bauer wird zum Keil im weißen Lager.} Nf3 {Nicht 4.e3? Lb4+ 5.Ld2 dxe3! und nach 6.Lxb4?? exf2+ 7.Ke2 fxg1S+! gewinnt Schwarz – die Lasker-Falle.} Nc6 g3 {Weiß fianchettiert und greift den d4-Bauern später an.} Be6 Nbd2 Qd7 Bg2 {Weiß steht gut und behält den Mehrbauern.}`,
      },
    ],
  },
  {
    id: 'spanisch',
    name: 'Spanische Partie',
    side: 'white',
    level: 3,
    eco: 'C60–C99',
    emoji: '🇪🇸',
    color: '#ef5b57',
    tagline: 'Die tiefste Eröffnung des Schachs – Druck über Jahrzehnte.',
    description:
      'Die Spanische Partie (1.e4 e5 2.Sf3 Sc6 3.Lb5) ist seit über 150 Jahren die Prüfung für 1…e5 auf höchstem Niveau. Weiß greift den Verteidiger von e5 an und baut langfristigen Druck auf. Du lernst die geschlossene Hauptvariante, die Berliner Mauer, die Abtauschvariante, die offene Variante und wie du dem Marshall-Angriff aus dem Weg gehst.',
    ideas: [
      'Lb5 greift den Springer an, der e5 deckt – ein indirekter Angriff auf das Zentrum.',
      'Weiß strebt c3 und d4 an, um ein großes Zentrum zu bauen.',
      'h3 verhindert …Lg4 und ist in vielen Linien ein Schlüsselzug.',
      'Der Läufer zieht sich oft über a4–b3 nach c2 zurück.',
      'Gegen den Marshall-Angriff hilft 8.a4 oder 8.h3.',
    ],
    puzzleTag: 'Ruy_Lopez',
    lines: [
      {
        id: 'geschlossen',
        name: 'Geschlossene Hauptvariante (Tschigorin)',
        pgn: `{Die Hauptvariante der Spanischen Partie.} e4 e5 Nf3 Nc6 Bb5 a6 {Die Morphy-Verteidigung: Schwarz stellt den Läufer sofort zur Rede.} Ba4 {Weiß behält den Druck.} Nf6 O-O Be7 Re1 {Deckt e4 und droht nun Lxc6 mit Bauerngewinn auf e5.} b5 Bb3 d6 c3 {Bereitet d4 vor und gibt dem Läufer c2 als Rückzug.} O-O h3 {Verhindert …Lg4 – ein typischer Spanisch-Zug.} Na5 Bc2 c5 d4 Qc7 Nbd2 {Der Springer geht über f1 nach g3. Ein Kampf mit vielen Plänen auf beiden Flügeln.}`,
      },
      {
        id: 'berlin',
        name: 'Berliner Verteidigung',
        pgn: `{Die „Berliner Mauer“ – berühmt durch Kramnik gegen Kasparow 2000.} e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 {Schwarz nimmt den Bauern – Weiß holt ihn zurück.} d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8 {Das Berliner Endspiel: Schwarz hat das Läuferpaar, aber verloren das Rochaderecht.} Nc3 Ke8 h3 {Weiß hat einen Raumvorteil am Königsflügel und spielt auf die Bauernmehrheit.}`,
      },
      {
        id: 'abtausch',
        name: 'Abtauschvariante',
        pgn: `{Weiß gibt das Läuferpaar für eine bessere Bauernstruktur.} e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 {Die Abtauschvariante – Fischers Lieblingswaffe.} dxc6 O-O {Jetzt droht Sxe5, weil Dd4 die Figur zurückgewinnen würde.} f6 d4 exd4 Nxd4 c5 Nb3 Qxd1 Rxd1 {Weiß hat am Königsflügel eine gesunde Bauernmehrheit. Im Endspiel ist das langfristig ein Vorteil.}`,
      },
      {
        id: 'anti-marshall',
        name: 'Anti-Marshall mit 8.a4',
        pgn: `{Der Marshall-Angriff (8.c3 d5!) ist extrem gefährlich. Weiß weicht ihm aus.} e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O a4 {Greift den b5-Bauern an und vermeidet den Marshall.} b4 d3 d6 a5 {Fixiert den Damenflügel – der Läufer b3 behält seine starke Diagonale.}`,
      },
      {
        id: 'offen',
        name: 'Offene Variante',
        pgn: `{Schwarz schlägt auf e4 und spielt aktiv.} e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 {Weiß öffnet das Zentrum, solange der schwarze König noch dort steht.} b5 Bb3 d5 dxe5 Be6 c3 Bc5 Nbd2 O-O Bc2 {Weiß greift den Springer e4 an. Typisch offen: Druck gegen e4 und Raumvorteil durch e5.}`,
      },
    ],
  },

  // ───────────────────────────── Schwarz ─────────────────────────────
  {
    id: 'fallen-schwarz',
    name: 'Fallen & Tricks mit Schwarz',
    side: 'black',
    level: 1,
    eco: 'C20–D08',
    emoji: '🪤',
    color: '#a984f5',
    tagline: 'Wehre Frühangriffe ab und lass Gegner in klassische Fallen laufen.',
    description:
      'Viele Partien auf Vereins- und Online-Niveau werden in den ersten zehn Zügen entschieden. In diesem Kurs lernst du, wie du das Schäfermatt sicher abwehrst und wie du mit Schwarz selbst klassische Fallen stellst – die Elefantenfalle, die Blackburne-Falle, die Englund-Falle und die spektakuläre Lasker-Falle mit Unterverwandlung.',
    ideas: [
      'Gegen frühe Damenausflüge: Entwickeln mit Tempo und f7 decken.',
      'Eine Falle funktioniert nur, wenn der Gegner gierig wird.',
      'Fesselungen können „falsch“ sein – prüfe immer, was hinter der Figur steht.',
    ],
    puzzleTag: 'Englund_Gambit|Queens_Gambit_Declined|Italian_Game',
    lines: [
      {
        id: 'schaefermatt',
        name: 'Schäfermatt abwehren',
        pgn: `{Weiß droht schon im dritten Zug Matt auf f7. So bleibst du ruhig.} e4 e5 Bc4 Nc6 Qh5 {Droht Dxf7#!} g6 {Blockiert die Dame. Nicht 3…Sf6?? 4.Dxf7#.} Qf3 {Neue Mattdrohung auf f7.} Nf6 {Deckt f7 und entwickelt mit Tempo.} Ne2 Bg7 {Schwarz hat sich bequem entwickelt; die weiße Dame steht ungünstig.}`,
      },
      {
        id: 'elefantenfalle',
        name: 'Die Elefantenfalle',
        pgn: `{Eine Falle aus dem Damengambit, die selbst Meistern passiert ist.} d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 {Scheinbar lässt Schwarz d5 im Stich.} cxd5 exd5 Nxd5 {Der Springer nimmt den „ungedeckten“ Bauern …} Nxd5 {Schwarz gibt die Dame!} Bxd8 Bb4+ {Zwischenschach – das ist der Trick.} Qd2 Bxd2+ Kxd2 Kxd8 {Schwarz hat eine ganze Figur gewonnen.}`,
      },
      {
        id: 'blackburne',
        name: 'Blackburne-Shilling-Falle',
        pgn: `{Eine freche Falle in der Italienischen Partie.} e4 e5 Nf3 Nc6 Bc4 Nd4 {Lädt Weiß ein, e5 zu nehmen.} Nxe5 Qg5 {Doppelangriff auf e5 und g2!} Nxf7 Qxg2 {Der Turm h1 ist angegriffen.} Rf1 Qxe4+ Be2 Nf3# {Ersticktes Matt! Der Läufer e2 ist gefesselt und kann nicht schlagen.}`,
      },
      {
        id: 'englund',
        name: 'Englund-Gambit-Falle',
        pgn: `{Ein riskantes Gambit gegen 1.d4 – mit einer tödlichen Falle.} d4 e5 dxe5 Nc6 Nf3 Qe7 {Droht Db4+ mit Angriff auf b2.} Bf4 Qb4+ Bd2 Qxb2 Bc3 Bb4 {Fesselt den Läufer – und die Dame muss eingreifen.} Qd2 Bxc3 Qxc3 Qc1# {Matt auf der Grundreihe!}`,
      },
      {
        id: 'lasker',
        name: 'Lasker-Falle (Albin)',
        pgn: `{Die spektakulärste Eröffnungsfalle: mit Unterverwandlung zum Springer!} d4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 {Greift f2 an.} Bxb4 exf2+ {Schach – und der Bauer f2 greift g1 an.} Ke2 fxg1=N+ {Unterverwandlung in einen Springer mit Schach! Mit einer Dame wäre es kein Schach. Schwarz gewinnt entscheidend Material.}`,
      },
    ],
  },
  {
    id: 'skandinavisch',
    name: 'Skandinavische Verteidigung',
    side: 'black',
    level: 1,
    eco: 'B01',
    emoji: '❄️',
    color: '#7cc4f5',
    tagline: 'Sofort Klarheit gegen 1.e4 – du bestimmst das Spiel ab Zug 1.',
    description:
      'Mit 1…d5 greift Schwarz den e4-Bauern sofort an. Nach 2.exd5 Dxd5 steht die Dame zwar früh im Spiel, doch Schwarz bekommt eine klare Struktur und einfache Pläne. Perfekt, wenn du wenig Theorie lernen und Weiß deine Eröffnung aufzwingen willst.',
    ideas: [
      'Nach 3.Sc3 zieht sich die Dame nach a5 oder d6 zurück.',
      'Der Läufer c8 kommt vor …e6 nach f5 oder g4.',
      'Die Struktur c6/e6 ist sehr solide (ähnlich wie Caro-Kann).',
      'Bei …Lg4 und …Sc6 ist die lange Rochade ein aggressiver Plan.',
    ],
    puzzleTag: 'Scandinavian_Defense',
    lines: [
      {
        id: 'da5',
        name: 'Hauptvariante 3…Da5',
        pgn: `{Der klassische Weg.} e4 d5 {Sofortiger Angriff auf e4.} exd5 Qxd5 Nc3 {Weiß greift die Dame mit Tempo an.} Qa5 {Von a5 fesselt die Dame den Springer c3 und beobachtet e5.} d4 Nf6 Nf3 c6 {Gibt der Dame ein Rückzugsfeld auf c7 und kontrolliert b5.} Bc4 Bf5 {Der Läufer kommt vor …e6 heraus.} Bd2 e6 Qe2 Bb4 O-O-O Nbd7 a3 Bxc3 Bxc3 Qc7 {Solide: Schwarz hat eine feste Stellung und keine Schwächen.}`,
      },
      {
        id: 'dd6',
        name: 'Moderne Variante 3…Dd6',
        pgn: `{Die Dame steht auf d6 zentral und sicher.} e4 d5 exd5 Qxd5 Nc3 Qd6 {Die moderne Fortsetzung.} d4 Nf6 Nf3 a6 {Verhindert Sb5 und Lf4-Ideen mit Tempo.} Be2 Nc6 O-O Bf5 Be3 e6 {Schwarz entwickelt harmonisch und kann lang rochieren.}`,
      },
      {
        id: 'gegen-d4',
        name: 'Gegen 3.d4 – aggressiv lang rochieren',
        pgn: `{Wenn Weiß die Dame nicht sofort angreift.} e4 d5 exd5 Qxd5 d4 Nf6 Nf3 Bg4 {Fesselt den Springer und erhöht den Druck auf d4.} Be2 e6 O-O Nc6 {Der d4-Bauer steht unter Beschuss.} c4 Qa5 Nc3 O-O-O {Die lange Rochade – der Turm d8 greift sofort d4 an.}`,
      },
    ],
  },
  {
    id: 'caro-kann',
    name: 'Caro-Kann',
    side: 'black',
    level: 2,
    eco: 'B10–B19',
    emoji: '🛡️',
    color: '#5c8bb0',
    tagline: 'Die solideste Antwort auf 1.e4 – sicher, aber voller Gift.',
    description:
      'Mit 1…c6 und 2…d5 baut Schwarz eine felsenfeste Stellung, ohne den Läufer c8 einzusperren. Das Caro-Kann ist die Wahl von Weltmeistern wie Karpow und Carlsen. Du lernst alle großen Systeme: Vorstoß, Klassisch, Abtausch, Panow-Angriff und Zweispringer.',
    ideas: [
      '…c6 bereitet …d5 vor, ohne den Läufer c8 einzusperren.',
      'Der Läufer kommt nach f5 oder g4 – erst danach folgt …e6.',
      'In der Vorstoßvariante greift Schwarz mit …c5 die Bauernkette an.',
      'Gegen den Panow entsteht ein isolierter Damenbauer – Schwarz blockiert d5.',
    ],
    puzzleTag: 'Caro-Kann_Defense',
    lines: [
      {
        id: 'vorstoss',
        name: 'Vorstoßvariante',
        pgn: `{Weiß gewinnt Raum mit 3.e5.} e4 c6 d4 d5 e5 {Die Vorstoßvariante.} Bf5 {Der Läufer kommt heraus, bevor …e6 ihn einsperrt.} Nf3 e6 Be2 c5 {Der typische Gegenschlag gegen die Bauernkette.} Be3 Nd7 O-O Ne7 {Der Springer geht nach c6 oder f5 – er blockiert den Läufer nicht.} c3 Nc6 {Schwarz übt starken Druck auf d4 aus.}`,
      },
      {
        id: 'klassisch',
        name: 'Klassische Variante',
        pgn: `{Die Hauptvariante: Schwarz tauscht im Zentrum und entwickelt den Läufer.} e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 {Greift den Springer an und entwickelt.} Ng3 Bg6 h4 {Droht h5 mit Läuferfang.} h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bd2 Ngf6 O-O-O Be7 Ne4 Nxe4 Qxe4 Nf6 {Schwarz steht solide; Weiß hat etwas mehr Raum.}`,
      },
      {
        id: 'abtausch',
        name: 'Abtauschvariante',
        pgn: `{Weiß tauscht früh und spielt auf Entwicklungsvorsprung.} e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4 {Der Läufer kommt aktiv ins Spiel.} Qb3 {Greift b7 an.} Qd7 Nd2 e6 Ngf3 Bxf3 Nxf3 Bd6 {Schwarz tauscht den aktiven weißen Läufer ab und steht bequem.}`,
      },
      {
        id: 'panow',
        name: 'Panow-Angriff',
        pgn: `{Weiß spielt aggressiv auf einen isolierten Damenbauern.} e4 c6 d4 d5 exd5 cxd5 c4 {Der Panow-Angriff.} Nf6 Nc3 e6 Nf3 Be7 cxd5 Nxd5 {Der Springer blockiert das Feld vor dem isolierten Bauern.} Bd3 Nc6 O-O O-O Re1 Bf6 {Schwarz übt Druck auf d4 aus – der isolierte Bauer ist langfristig eine Schwäche.}`,
      },
      {
        id: 'zweispringer',
        name: 'Zweispringer-Variante',
        pgn: `{Weiß entwickelt beide Springer früh.} e4 c6 Nc3 d5 Nf3 Bg4 {Fesselt den Springer.} h3 Bxf3 Qxf3 e6 {Schwarz baut eine solide Struktur gegen das Läuferpaar.} d4 Nf6 Bd3 dxe4 Nxe4 Nxe4 Qxe4 Nd7 {Schwarz steht sehr solide und plant …Sf6 und …Ld6.}`,
      },
    ],
  },
  {
    id: 'franzoesisch',
    name: 'Französische Verteidigung',
    side: 'black',
    level: 2,
    eco: 'C00–C19',
    emoji: '🇫🇷',
    color: '#4c6ef5',
    tagline: 'Gegenangriff auf die Bauernkette – für Kämpfer mit Geduld.',
    description:
      'Nach 1.e4 e6 2.d4 d5 entsteht ein strategischer Kampf um das Zentrum. Schwarz akzeptiert etwas weniger Raum und greift dafür die weiße Bauernkette mit …c5 und …f6 an. Du lernst Vorstoß, Abtausch, Winawer, Tarrasch und die klassische Variante.',
    ideas: [
      'Die Bauernkette d4–e5 wird an der Basis (d4) mit …c5 angegriffen.',
      '…Db6 und …Sc6 erhöhen den Druck auf d4.',
      'Der Läufer c8 ist das „Sorgenkind“ – oft wird er über d7 oder b7 aktiviert.',
      'Gegen den Winawer entsteht ein Kampf zwischen Läuferpaar und Struktur.',
    ],
    puzzleTag: 'French_Defense',
    lines: [
      {
        id: 'vorstoss',
        name: 'Vorstoßvariante',
        pgn: `{Weiß sperrt das Zentrum mit 3.e5.} e4 e6 d4 d5 e5 c5 {Sofort greift Schwarz die Basis der Kette an.} c3 Nc6 Nf3 Qb6 {Drei Figuren greifen d4 an.} a3 {Bereitet b4 vor.} c4 {Schwarz schließt den Damenflügel und verhindert b4 mit Raumgewinn.} Nbd2 Na5 {Der Springer zielt auf b3.} Rb1 Bd7 {Schwarz hat ein stabiles Spiel am Damenflügel.}`,
      },
      {
        id: 'abtausch',
        name: 'Abtauschvariante',
        pgn: `{Weiß öffnet die Stellung früh – symmetrisch, aber nicht harmlos.} e4 e6 d4 d5 exd5 exd5 {Der Läufer c8 ist jetzt frei!} Bd3 Nc6 c3 Bd6 Nf3 Nge7 {Von e7 blockiert der Springer nicht den Läufer und kann nach g6 oder f5.} O-O Bg4 Re1 Qd7 {Schwarz kann lang rochieren und auf Angriff spielen.}`,
      },
      {
        id: 'winawer',
        name: 'Winawer-Variante',
        pgn: `{Die schärfste Fortsetzung – Schwarz fesselt sofort.} e4 e6 d4 d5 Nc3 Bb4 {Fesselt den Springer und greift e4 indirekt an.} e5 c5 a3 Bxc3+ bxc3 {Weiß hat das Läuferpaar, aber Doppelbauern.} Ne7 Qg4 {Angriff auf g7!} Qc7 {Schwarz opfert den Königsflügel für Gegenspiel.} Qxg7 Rg8 Qxh7 cxd4 Ne2 Nbc6 f4 Bd7 {Die berüchtigte „Vergiftete Bauern“-Variante: hochkomplex, Schwarz hat starkes Gegenspiel im Zentrum.}`,
      },
      {
        id: 'tarrasch',
        name: 'Tarrasch-Variante',
        pgn: `{Weiß vermeidet die Fesselung mit 3.Sd2.} e4 e6 d4 d5 Nd2 c5 {Der direkte Gegenschlag.} exd5 Qxd5 Ngf3 cxd4 Bc4 Qd6 O-O Nf6 Nb3 Nc6 Nbxd4 Nxd4 Nxd4 a6 {Schwarz hat eine solide Stellung und plant …Dc7 und …Ld6.}`,
      },
      {
        id: 'klassisch',
        name: 'Klassische Variante',
        pgn: `{Schwarz entwickelt und Weiß fesselt.} e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7 f4 a6 {Bereitet …c5 vor, ohne Sb5 zuzulassen.} Nf3 c5 Qd2 Nc6 {Schwarz greift d4 an – typischer Französisch-Kampf.}`,
      },
    ],
  },
  {
    id: 'e5-schwarz',
    name: 'Offene Spiele mit 1…e5',
    side: 'black',
    level: 2,
    eco: 'C20–C99',
    emoji: '⚔️',
    color: '#f2973c',
    tagline: 'Ein komplettes, klassisches Repertoire gegen 1.e4.',
    description:
      'Die natürlichste Antwort auf 1.e4 ist 1…e5. Dafür musst du aber gegen viele weiße Systeme gewappnet sein: Italienisch, Schottisch, Spanisch, Königsgambit und Wiener Partie. Dieser Kurs gibt dir für jedes davon einen soliden, gut verständlichen Weg.',
    ideas: [
      'Gegen Italienisch: …Lc5, …Sf6, …d6 – symmetrisch und solide.',
      'Gegen Spanisch: Die Berliner Verteidigung ist sicher wie ein Fels.',
      'Gegen Gambits: Material zurückgeben, um schnell zu entwickeln.',
    ],
    puzzleTag: 'Italian_Game|Scotch_Game|Ruy_Lopez|Kings_Gambit|Vienna_Game',
    lines: [
      {
        id: 'gegen-italienisch',
        name: 'Gegen Italienisch',
        pgn: `{Schwarz spiegelt den weißen Aufbau.} e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O a6 {Gibt dem Läufer das Feld a7.} a4 Ba7 Re1 O-O h3 h6 {Beide Seiten verhindern Fesselungen. Ein ruhiger, ausgeglichener Kampf.}`,
      },
      {
        id: 'gegen-schottisch',
        name: 'Gegen Schottisch',
        pgn: `{Weiß öffnet das Zentrum mit 3.d4.} e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 {Greift den Springer an.} Be3 Qf6 {Doppelter Druck auf d4.} c3 Nge7 Bc4 O-O O-O Bb6 {Schwarz steht aktiv und harmonisch entwickelt.}`,
      },
      {
        id: 'gegen-spanisch-berlin',
        name: 'Gegen Spanisch: Berliner',
        pgn: `{Die sicherste Waffe gegen die Spanische Partie.} e4 e5 Nf3 Nc6 Bb5 Nf6 {Die Berliner Verteidigung.} O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8 {Das Berliner Endspiel: Schwarz hat das Läuferpaar und eine sehr solide Stellung.}`,
      },
      {
        id: 'gegen-anti-berlin',
        name: 'Gegen Spanisch: 4.d3',
        pgn: `{Weiß weicht dem Berliner Endspiel aus.} e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Bc5 {Der Läufer steht aktiv.} c3 O-O O-O d6 {Schwarz steht bequem und kann später …Se7 oder …a6 spielen.}`,
      },
      {
        id: 'gegen-koenigsgambit',
        name: 'Gegen das Königsgambit',
        pgn: `{Weiß opfert einen Bauern für schnelle Entwicklung und die f-Linie.} e4 e5 f4 exf4 {Schwarz nimmt an.} Nf3 d5 {Die moderne Verteidigung: Schwarz gibt sofort Material zurück und öffnet seine Figuren.} exd5 Nf6 Bc4 Nxd5 O-O Be7 {Schwarz hat eine gesunde, bequeme Stellung.}`,
      },
      {
        id: 'gegen-wiener',
        name: 'Gegen die Wiener Partie',
        pgn: `{Weiß bereitet f4 vor.} e4 e5 Nc3 Nf6 f4 d5 {Der Gegenschlag im Zentrum ist die beste Antwort.} fxe5 Nxe4 {Der Springer steht stark im Zentrum.} Nf3 Be7 d4 O-O Bd3 f5 {Schwarz stützt den Springer e4. Komplexes, ausgeglichenes Spiel.}`,
      },
    ],
  },
  {
    id: 'slawisch-schwarz',
    name: 'Slawisch mit Schwarz',
    side: 'black',
    level: 2,
    eco: 'D10–D19',
    emoji: '🪨',
    color: '#95af8a',
    tagline: 'Felsenfest gegen 1.d4 – und eine Antwort auf das Londoner System.',
    description:
      'Die Slawische Verteidigung (1.d4 d5 2.c4 c6) deckt d5 mit dem c-Bauern und lässt den Läufer c8 frei. Sie gilt als eine der verlässlichsten Eröffnungen überhaupt. Dazu lernst du die stärkste Antwort auf das beliebte Londoner System.',
    ideas: [
      'Der Läufer c8 kommt nach f5 oder g4, bevor …e6 gespielt wird.',
      'Nach …dxc4 versucht Schwarz, den Bauern mit …b5 zu halten – Weiß verhindert das mit a4.',
      'Gegen Londoner: …c5 und …Db6 greifen sofort b2 an.',
    ],
    puzzleTag: 'Slav_Defense|Queens_Pawn_Game',
    lines: [
      {
        id: 'haupt',
        name: 'Hauptvariante',
        pgn: `{Die klassische Slawische Verteidigung.} d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 {Schwarz nimmt den Bauern.} a4 Bf5 {Der Läufer kommt vor …e6 heraus.} e3 e6 Bxc4 Bb4 {Fesselt den Springer und kontrolliert e4.} O-O Nbd7 Qe2 Bg6 e4 O-O {Schwarz ist voll entwickelt; Weiß hat das Zentrum besetzt.}`,
      },
      {
        id: 'abtausch',
        name: 'Abtauschvariante',
        pgn: `{Symmetrisch – aber Schwarz muss genau spielen.} d4 d5 c4 c6 cxd5 cxd5 Nc3 Nf6 Bf4 Nc6 e3 Bf5 Nf3 e6 Bb5 Bb4 Ne5 Qa5 {Schwarz kopiert geschickt die weiße Aktivität und erhöht den Druck auf c3.}`,
      },
      {
        id: 'ruhig',
        name: 'Gegen 4.e3',
        pgn: `{Weiß spielt ruhig und will den Läufer f5 jagen.} d4 d5 c4 c6 Nf3 Nf6 e3 Bf5 Nc3 e6 Nh4 {Weiß jagt den Läufer.} Bg6 Nxg6 hxg6 {Der Tausch öffnet die h-Linie für den schwarzen Turm.} Bd3 Nbd7 O-O Bd6 {Solide und aktiv.}`,
      },
      {
        id: 'gegen-london',
        name: 'Gegen das Londoner System',
        pgn: `{Die beste Methode, den Londoner unangenehm zu machen.} d4 d5 Bf4 c5 {Sofortiger Angriff im Zentrum.} e3 Nc6 c3 Qb6 {Der Bauer b2 ist angegriffen und der Läufer f4 fehlt bei der Verteidigung.} Qb3 c4 {Schwarz weicht dem Damentausch aus und gewinnt Raum.} Qc2 Bf5 Qc1 e6 {Schwarz hat eine angenehme Stellung mit Raumvorteil am Damenflügel.}`,
      },
    ],
  },
  {
    id: 'koenigsindisch',
    name: 'Königsindische Verteidigung',
    side: 'black',
    level: 3,
    eco: 'E60–E99',
    emoji: '🐉',
    color: '#e8590c',
    tagline: 'Dynamisches Gegenspiel – Kasparows und Fischers Waffe.',
    description:
      'In der Königsindischen Verteidigung überlässt Schwarz Weiß zunächst das Zentrum, um es später mit …e5 oder …c5 anzugreifen. Häufig entstehen Partien mit Angriffen auf entgegengesetzten Flügeln: Weiß am Damenflügel, Schwarz mit …f5–f4–g5 gegen den weißen König.',
    ideas: [
      'Fianchetto: Der Läufer g7 wirkt über die lange Diagonale.',
      'Der Zentrumsschlag …e5 ist der wichtigste Plan.',
      'Nach d5 (geschlossenes Zentrum) spielt Schwarz …Se7, …Sd7 und …f5.',
      'Schwarz greift am Königsflügel an, Weiß am Damenflügel – Tempo ist alles.',
    ],
    puzzleTag: 'Kings_Indian_Defense|Indian_Defense',
    lines: [
      {
        id: 'mar-del-plata',
        name: 'Klassisch: Mar del Plata',
        pgn: `{Die berühmteste Variante der Königsindischen Verteidigung.} d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 {Der typische Zentrumsschlag.} O-O Nc6 d5 {Weiß schließt das Zentrum.} Ne7 {Der Springer macht den Weg für den f-Bauern frei.} Ne1 Nd7 {Bereitet …f5 vor.} Nd3 f5 Bd2 Nf6 f3 f4 {Schwarz gewinnt Raum am Königsflügel. Es folgt …g5–g4 – ein Wettlauf der Angriffe!}`,
      },
      {
        id: 'saemisch',
        name: 'Sämisch-Variante',
        pgn: `{Weiß stützt e4 mit f3 und plant oft die lange Rochade.} d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 {Die Sämisch-Variante.} O-O Be3 e5 d5 Nh5 {Der Springer bereitet …f5 vor und nutzt das Feld f4.} Qd2 f5 {Schwarz greift sofort das Zentrum an.} O-O-O Nd7 {Ein scharfer Kampf mit Angriffen auf beiden Seiten.}`,
      },
      {
        id: 'vierbauern',
        name: 'Vierbauernangriff',
        pgn: `{Weiß baut ein riesiges Bauernzentrum.} d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4 O-O Nf3 c5 {Sofortiger Angriff auf das überdehnte Zentrum.} d5 e6 Be2 exd5 cxd5 Bg4 {Schwarz tauscht den wichtigen Verteidiger von e5.} O-O Nbd7 {Schwarz steht aktiv und belagert das Feld e5.}`,
      },
      {
        id: 'fianchetto',
        name: 'Fianchetto-Variante',
        pgn: `{Weiß fianchettiert ebenfalls und spielt positionell.} d4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6 O-O Nbd7 Nc3 e5 e4 c6 h3 Qb6 {Druck auf d4 und b2. Schwarz hat ein flexibles, aktives Spiel.}`,
      },
    ],
  },
  {
    id: 'najdorf',
    name: 'Sizilianisch: Najdorf',
    side: 'black',
    level: 4,
    eco: 'B90–B99',
    emoji: '🌋',
    color: '#d6336c',
    tagline: 'Die schärfste Eröffnung der Welt – Fischers und Kasparows Liebling.',
    description:
      'Die Najdorf-Variante (1.e4 c5 2.Sf3 d6 3.d4 cxd4 4.Sxd4 Sf6 5.Sc3 a6) gilt als „Cadillac“ der Eröffnungen. Der kleine Zug 5…a6 verhindert Sb5 und bereitet …e5 oder …b5 vor. Dazu lernst du die wichtigsten Anti-Sizilianer: Alapin (2.c3) und Rossolimo/Moskauer Variante (3.Lb5+).',
    ideas: [
      '…a6 verhindert Sb5 und Lb5 und bereitet …b5 vor.',
      'Typisch ist …e5 mit einem Loch auf d5 – das Feld muss kontrolliert werden.',
      'Gegen den Englischen Angriff (Le3, f3, Dd2, 0-0-0) zählt jedes Tempo.',
      'Halboffene c-Linie: Der Turm c8 ist oft die stärkste Figur.',
    ],
    puzzleTag: 'Sicilian_Defense',
    lines: [
      {
        id: 'englisch',
        name: 'Englischer Angriff (6.Le3)',
        pgn: `{Der modernste Weg gegen die Najdorf.} e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 {Die Najdorf-Variante.} Be3 e5 {Vertreibt den Springer aus dem Zentrum.} Nb3 Be6 f3 Be7 Qd2 O-O O-O-O Nbd7 g4 b5 {Rochaden auf verschiedenen Seiten – ein Wettlauf der Bauernstürme!}`,
      },
      {
        id: 'lg5',
        name: 'Klassisch: 6.Lg5',
        pgn: `{Die klassische Hauptvariante mit scharfem Spiel.} e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Be7 Qf3 Qc7 O-O-O Nbd7 g4 b5 {Schwarz kontert am Damenflügel – höchste Taktik-Alarmstufe.}`,
      },
      {
        id: 'le2',
        name: 'Positionell: 6.Le2',
        pgn: `{Weiß spielt ruhig und positionell.} e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7 O-O O-O Be3 Be6 Qd2 Nbd7 a4 Rc8 {Der Kampf um das Feld d5 bestimmt die Partie.}`,
      },
      {
        id: 'klassisch-sc6',
        name: 'Klassisch: 2…Sc6 und 5…d6',
        pgn: `{Das klassische Sizilianisch – eng verwandt mit der Najdorf, aber mit früher Springerentwicklung.} e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6 {Die klassische Stellung.} Bg5 {Der Richter-Rauser-Angriff.} e6 Qd2 a6 O-O-O Bd7 {Schwarz rochiert später und spielt am Damenflügel mit …b5.}`,
      },
      {
        id: 'alapin',
        name: 'Anti-Sizilianisch: Alapin (2.c3)',
        pgn: `{Weiß will mit c3 und d4 ein klassisches Zentrum bauen.} e4 c5 c3 Nf6 {Greift e4 sofort an.} e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb5 dxe5 Nxe5 Bd7 {Schwarz tauscht den starken Springer und steht gut.}`,
      },
      {
        id: 'moskau',
        name: 'Anti-Sizilianisch: 3.Lb5+',
        pgn: `{Weiß vermeidet die offenen Systeme.} e4 c5 Nf3 d6 Bb5+ Bd7 Bxd7+ Qxd7 O-O Nc6 c3 Nf6 Re1 e6 d4 cxd4 cxd4 d5 e5 Ne4 {Schwarz hat ein bequemes Spiel; der Springer e4 steht stark.}`,
      },
    ],
  },
];

export const LEVELS: Record<number, { name: string; range: string; color: string }> = {
  1: { name: 'Einsteiger', range: 'bis ~1200', color: 'green' },
  2: { name: 'Fortgeschritten', range: '1200–1600', color: 'blue' },
  3: { name: 'Erfahren', range: '1600–2000', color: 'gold' },
  4: { name: 'Experte', range: '2000+', color: 'red' },
};
