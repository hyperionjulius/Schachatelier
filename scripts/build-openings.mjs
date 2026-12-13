// Baut public/data/openings.json aus der Lichess-Eröffnungsliste (CC0, data-raw/*.tsv).
// Jeder Eintrag: [eco, nameDe, nameEn, sanZüge, epd]
// Aufruf: node scripts/build-openings.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';

const FAMILIES = [
  ["Queen's Gambit Declined", 'Abgelehntes Damengambit'],
  ["Queen's Gambit Accepted", 'Angenommenes Damengambit'],
  ["Queen's Gambit Refused", 'Abgelehntes Damengambit'],
  ["Queen's Gambit", 'Damengambit'],
  ["King's Gambit Accepted", 'Angenommenes Königsgambit'],
  ["King's Gambit Declined", 'Abgelehntes Königsgambit'],
  ["King's Gambit", 'Königsgambit'],
  ["King's Indian Defense", 'Königsindische Verteidigung'],
  ["King's Indian Attack", 'Königsindischer Angriff'],
  ["Queen's Indian Defense", 'Damenindische Verteidigung'],
  ["Queen's Indian Accelerated", 'Damenindisch, beschleunigt'],
  ["Queen's Pawn Game", 'Damenbauernspiel'],
  ["King's Pawn Game", 'Königsbauernspiel'],
  ["King's Pawn Opening", 'Königsbauernspiel'],
  ['Nimzo-Indian Defense', 'Nimzoindische Verteidigung'],
  ['Bogo-Indian Defense', 'Bogoljubow-Indisch'],
  ['Old Indian Defense', 'Altindische Verteidigung'],
  ['Indian Defense', 'Indische Verteidigung'],
  ['Sicilian Defense', 'Sizilianische Verteidigung'],
  ['French Defense', 'Französische Verteidigung'],
  ['Caro-Kann Defense', 'Caro-Kann-Verteidigung'],
  ['Italian Game', 'Italienische Partie'],
  ['Ruy Lopez', 'Spanische Partie'],
  ['Scotch Game', 'Schottische Partie'],
  ['Scotch Gambit', 'Schottisches Gambit'],
  ["Petrov's Defense", 'Russische Verteidigung'],
  ['Russian Game', 'Russische Verteidigung'],
  ['Philidor Defense', 'Philidor-Verteidigung'],
  ['Four Knights Game', 'Vierspringerspiel'],
  ['Three Knights Opening', 'Dreispringerspiel'],
  ['Vienna Game', 'Wiener Partie'],
  ['Vienna Gambit', 'Wiener Gambit'],
  ["Bishop's Opening", 'Läuferspiel'],
  ['Center Game', 'Mittelgambit'],
  ['Danish Gambit', 'Nordisches Gambit'],
  ['Scandinavian Defense', 'Skandinavische Verteidigung'],
  ['Alekhine Defense', 'Aljechin-Verteidigung'],
  ['Pirc Defense', 'Pirc-Verteidigung'],
  ['Modern Defense', 'Moderne Verteidigung'],
  ['Nimzowitsch Defense', 'Nimzowitsch-Verteidigung'],
  ['Owen Defense', 'Owen-Verteidigung'],
  ['Semi-Slav Defense', 'Halbslawische Verteidigung'],
  ['Slav Defense', 'Slawische Verteidigung'],
  ['Grünfeld Defense', 'Grünfeld-Indische Verteidigung'],
  ['Benoni Defense', 'Benoni-Verteidigung'],
  ['Benko Gambit', 'Wolga-Gambit'],
  ['Dutch Defense', 'Holländische Verteidigung'],
  ['English Opening', 'Englische Eröffnung'],
  ['English Defense', 'Englische Verteidigung'],
  ['Réti Opening', 'Réti-Eröffnung'],
  ['Zukertort Opening', 'Zukertort-Eröffnung'],
  ['Catalan Opening', 'Katalanische Eröffnung'],
  ['Trompowsky Attack', 'Trompowsky-Angriff'],
  ['Bird Opening', 'Bird-Eröffnung'],
  ['Englund Gambit', 'Englund-Gambit'],
  ['Budapest Defense', 'Budapester Gambit'],
  ['Elephant Gambit', 'Elefantengambit'],
  ['Latvian Gambit', 'Lettisches Gambit'],
  ['Ponziani Opening', 'Ponziani-Eröffnung'],
  ['Polish Opening', 'Polnische Eröffnung'],
  ['Nimzo-Larsen Attack', 'Nimzowitsch-Larsen-Angriff'],
  ['Hungarian Opening', 'Ungarische Eröffnung'],
  ['Grob Opening', 'Grob-Angriff'],
  ['Van Geet Opening', 'Dunst-Eröffnung'],
  ['London System', 'Londoner System'],
  ['Colle System', 'Colle-System'],
  ['Torre Attack', 'Torre-Angriff'],
  ['Rat Defense', 'Ratten-Verteidigung'],
  ['Robatsch Defense', 'Robatsch-Verteidigung'],
  ['Czech Defense', 'Tschechische Verteidigung'],
  ['Tarrasch Defense', 'Tarrasch-Verteidigung'],
  ['Blackmar-Diemer Gambit', 'Blackmar-Diemer-Gambit'],
  ['Portuguese Opening', 'Portugiesische Eröffnung'],
  ['Kangaroo Defense', 'Känguru-Verteidigung'],
  ['Mieses Opening', 'Mieses-Eröffnung'],
  ['Saragossa Opening', 'Saragossa-Eröffnung'],
  ['Amar Opening', 'Amar-Eröffnung'],
  ['Clemenz Opening', 'Clemenz-Eröffnung'],
  ['Anderssen Opening', 'Anderssen-Eröffnung'],
  ['Durkin Opening', 'Durkin-Eröffnung'],
  ['Ware Opening', 'Ware-Eröffnung'],
  ['Barnes Opening', 'Barnes-Eröffnung'],
];

const PHRASES = [
  ['Main Line', 'Hauptvariante'],
  ['Exchange Variation', 'Abtauschvariante'],
  ['Advance Variation', 'Vorstoßvariante'],
  ['Classical Variation', 'Klassische Variante'],
  ['Closed Variation', 'Geschlossene Variante'],
  ['Open Variation', 'Offene Variante'],
  ['Modern Variation', 'Moderne Variante'],
  ['Accelerated Dragon', 'Beschleunigter Drache'],
  ['Dragon Variation', 'Drachenvariante'],
  ['Two Knights Defense', 'Zweispringerspiel im Nachzug'],
  ['Two Knights Variation', 'Zweispringer-Variante'],
  ['Berlin Defense', 'Berliner Verteidigung'],
  ['Fried Liver Attack', 'Fegatello-Angriff'],
  ['Giuoco Piano', 'Giuoco Piano'],
  ['Giuoco Pianissimo', 'Giuoco Pianissimo'],
  ['Morphy Defense', 'Morphy-Verteidigung'],
  ['Closed', 'Geschlossen'],
  ['Accepted', 'angenommen'],
  ['Declined', 'abgelehnt'],
  ['Deferred', 'aufgeschoben'],
  ['Countergambit', 'Gegengambit'],
];

const KEYWORDS = { Variation: 'Variante', Defense: 'Verteidigung', Attack: 'Angriff', Gambit: 'Gambit', Opening: 'Eröffnung', System: 'System', Game: 'Partie', Line: 'Linie', Trap: 'Falle', Formation: 'Aufbau', Countergambit: 'Gegengambit' };

function translatePart(s) {
  for (const [en, de] of PHRASES) s = s.split(en).join(de);
  // "Najdorf Variation" -> "Najdorf-Variante", "Fried Liver Attack" -> "Fried-Liver-Angriff"
  return s.replace(/((?:[A-ZÁÉÖÜ][\w'’.-]*\s)+)(Variation|Defense|Attack|Gambit|Opening|System|Game|Line|Trap|Formation|Countergambit)\b/g, (_m, words, kw) => {
    const w = words.trim().split(/\s+/).join('-');
    return `${w}-${KEYWORDS[kw]}`;
  });
}

function translate(name) {
  const [family, ...rest] = name.split(': ');
  let fam = family;
  let hit = false;
  for (const [en, de] of FAMILIES) {
    if (fam.startsWith(en)) { fam = de + fam.slice(en.length); hit = true; break; }
  }
  if (!hit) fam = translatePart(fam);
  if (!rest.length) return fam;
  const vars = rest.join(': ').split(', ').map(translatePart);
  return `${fam}: ${vars.join(', ')}`;
}

const out = [];
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const rows = fs.readFileSync(path.resolve('data-raw', `${f}.tsv`), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    for (const s of sans) chess.move(s);
    const epd = chess.fen().split(' ').slice(0, 4).join(' ');
    out.push([eco, translate(name), name, sans.join(' '), epd]);
  }
}
fs.mkdirSync('public/data', { recursive: true });
fs.writeFileSync('public/data/openings.json', JSON.stringify(out));
console.log(out.length, 'Eröffnungen');
for (const i of [0, 120, 500, 900, 1400, 1800, 2300, 2900, 3400]) console.log(out[i][1], '|', out[i][2]);
