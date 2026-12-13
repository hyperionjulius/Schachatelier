import { german, inputChess, playUci } from '../chess/model.mjs';
import { OPENINGS } from './library.mjs';

export const lessonHint = {
  italian: ['Welcher Bauernzug öffnet deiner Dame und dem Läufer auf f1 den Weg?', 'Besetze das Zentrum und öffne deinem Königsläufer eine Diagonale.', 'Entwickle eine Figur mit Angriff auf e5.', 'Wie deckst du e5 und entwickelst gleichzeitig eine Figur?', 'Auf welcher Diagonale nimmt dein Läufer f7 ins Visier?', 'Du kannst f2 ins Visier nehmen oder den Bauern e4 angreifen.'],
  ponziani: ['Gewinne Raum im Zentrum.', 'Antworte im Zentrum.', 'Greife den Bauern e5 an.', 'Entwickle den Springer mit Deckung von e5.', 'Bereite d4 mit dem c-Bauern vor.'],
  spanish: ['Öffne deinem Königsläufer den Weg ins Spiel.', 'Nimm ebenfalls Raum im Zentrum ein.', 'Entwickle mit Angriff auf e5.', 'Entwickle mit Deckung von e5.', 'Welche Figur verteidigt den Bauern e5? Greife sie an.'],
  sicilian: ['Öffne eine Diagonale für deinen Königsläufer.', 'Kontrolliere d4 vom Damenflügel aus.'],
  queens: ['Besetze das Zentrum mit dem Damenbauern.', 'Blockiere den gegnerischen Damenbauern.', 'Wie kannst du den Bauern auf d5 seitlich angreifen?'],
  french: ['Beanspruche Raum im Zentrum mit dem Königsbauern.', 'Bereite den Vorstoß des Damenbauern vor.', 'Nutze den Raum für ein breites Bauernzentrum.', 'Greife den Bauern e4 mit einem Bauern an.'],
};

export function describeLine(opening, history) {
  const lines = OPENINGS[opening]?.lines || [];
  const matches = lines.filter(line => {
    const sequence = line.moves.split(' ');
    return history.every((san,i) => san === sequence[i]);
  });
  return matches.length === 1 ? matches[0].name : '';
}

export function lineOptions(opening, name) {
  const line = OPENINGS[opening]?.lines.find(row => row.name === name);
  return line ? { opening, line: name, plies: line.moves.split(' ').length, answerMix: 'book', blind: false } : { opening };
}

export function consequence(input, playedUci, notation = 'de') {
  if (!playedUci?.length) return '';
  const board = inputChess(input);
  const own = playUci(board, playedUci[0]);
  const name = san => notation === 'de' ? german(san) : san;
  if (board.isCheckmate()) return 'Schachmatt. Der König hat keine legale Antwort.';
  if (board.isStalemate()) return 'Patt. Der Gegner hat keinen legalen Zug mehr.';
  if (!playedUci[1]) return '';
  const reply = playUci(board, playedUci[1]);
  if (board.isCheckmate()) return 'Erlaubt Matt mit ' + name(reply.san);
  const piece = { p:'den Bauern', n:'den Springer', b:'den Läufer', r:'den Turm', q:'die Dame' };
  const square = reply.isEnPassant() ? reply.to[0] + reply.from[1] : reply.to;
  if (reply.captured) return 'Mit ' + name(reply.san) + ' kann der Gegner ' + piece[reply.captured] + ' auf ' + square + ' schlagen.';
  if (board.isCheck()) return name(reply.san) + ' gibt Schach und erzwingt eine Antwort.';
  if (own.isKingsideCastle() || own.isQueensideCastle()) return 'Die Rochade bringt den Turm ins Spiel.';
  const threatened = board.board().flat().filter(p => p && p.color === own.color && 'qr'.includes(p.type)
    && board.attackers(p.square,reply.color).includes(reply.to));
  if (threatened.length) return 'Nach ' + name(reply.san) + ' ist ' + (threatened[0].type === 'q' ? 'die Dame' : 'der Turm') + ' auf ' + threatened[0].square + ' angegriffen.';
  return 'Was würdest du auf ' + name(reply.san) + ' antworten?';
}

export function makeDrill(review, topic) {
  const input = review.input;
  const best = review.analysis?.bestUci?.[0];
  if (!input || !best || best === review.node.uci) return null;
  const board = inputChess(input);
  return {
    id: 'entscheidung:' + board.fen().split(' ').slice(0,4).join(' '),
    payload: { kind: 'partiefehler', topic, input, best: [best], played: review.node.uci },
  };
}

export function scoredMoves(tree, scores, path) {
  return path.flatMap(id => scores?.[id] && scores[id].uci === tree.nodes[id].uci ? [{ id, ...scores[id] }] : []);
}

export const hasMate = row => [row.before,row.score,row.position?.lines?.[0]?.score,row.playedLine?.score].some(s => s?.type === 'mate');

export function summarize(rows) {
  const measured = rows.filter(r => Number.isFinite(r.loss));
  const cp = measured.filter(row => !hasMate(row));
  return { count: measured.length, errors: measured.filter(r => r.loss >= 90).length,
    average: cp.length ? Math.round(cp.reduce((sum,r) => sum + r.loss, 0) / cp.length) : null };
}

// Prefer due cards, then unmastered positions. Never claim a future card is due.
export function practiceSet(reviews, now = Date.now(), limit = 5) {
  const ordered = reviews.filter(card => (card.due <= now || card.box === 0)
    && (card.payload.puzzle || card.payload.visual || card.payload.best?.length))
    .sort((a,b) => Number(a.due > now) - Number(b.due > now) || a.box-b.box || a.due-b.due);
  const seen = new Set();
  return ordered.filter(({payload}) => {
    const key = payload.puzzle?.id || JSON.stringify([payload.input, payload.visual || payload.best]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0,limit);
}

// Only describe direct effects of the actual legal move. Never infer a forced win.
export function candidateIdea(input, uci, notation='de') {
  if(!input || !uci) return '';
  const position=inputChess(input);
  const move=playUci(position,uci);
  const name=notation==='de' ? german(move.san) : move.san;
  if(position.isCheckmate())return name+' setzt sofort matt.';
  if(position.isCheck())return name+' gibt Schach.';
  if(move.isKingsideCastle() || move.isQueensideCastle())return name+' bringt den Turm ins Spiel.';
  const label={q:'die Dame',r:'den Turm',b:'den Läufer',n:'den Springer',p:'den Bauern'};
  if(move.captured)return name+' schlägt '+label[move.captured]+'.';
  const victim=position.board().flat().filter(p=>p && p.color!==move.color && 'qrbn'.includes(p.type)
    && position.attackers(p.square,move.color).includes(move.to))
    .sort((a,b)=>'qrbn'.indexOf(a.type)-'qrbn'.indexOf(b.type))[0];
  if(victim)return name+' greift '+label[victim.type]+' auf '+victim.square+' an.';
  if(move.piece==='p' && ['d4','e4','d5','e5'].includes(move.to))return name+' besetzt das Zentrum.';
  if(['b','n'].includes(move.piece) && move.from[1]===(move.color==='w'?'1':'8') && move.to[1]!==move.from[1])
    return name+' entwickelt '+label[move.piece]+'.';
  return '';
}
