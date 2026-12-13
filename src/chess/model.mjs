import { Chess } from 'chess.js';
import { parsePgn } from 'chessops/pgn';

export const START_FEN = new Chess().fen();
export const UCI_MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function makeTree(fen = START_FEN) {
  const validated = new Chess(fen).fen();
  return { origin: validated, nodes: [{ parent: null, uci: null, san: null }] };
}

export function asUci(move) {
  return move.from + move.to + (move.promotion || '');
}

export function playUci(chess, uci) {
  if (!UCI_MOVE.test(uci)) throw new Error('Ungültige Koordinatennotation.');
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export function pathTo(tree, cursor) {
  const path = [];
  for (let index = cursor; index > 0;) {
    const node = tree.nodes[index];
    if (!node || !Number.isInteger(node.parent) || node.parent < 0 || node.parent >= index) {
      throw new Error('Ungültiger Zugbaum.');
    }
    path.push(index);
    index = node.parent;
  }
  return path.reverse();
}

export function positionAt(tree, cursor) {
  const chess = new Chess(tree.origin);
  for (const id of pathTo(tree, cursor)) playUci(chess, tree.nodes[id].uci);
  return chess;
}

export function addMove(tree, parent, input) {
  const chess = positionAt(tree, parent);
  const move = typeof input === 'string' && UCI_MOVE.test(input)
    ? playUci(chess, input)
    : chess.move(input);
  const uci = asUci(move);
  const existing = tree.nodes.findIndex(node => node.parent === parent && node.uci === uci);
  if (existing >= 0) return { tree, cursor: existing };
  return {
    tree: { ...tree, nodes: [...tree.nodes, { parent, uci, san: move.san }] },
    cursor: tree.nodes.length,
  };
}

export function positionInput(tree, cursor) {
  return { fen: tree.origin, moves: pathTo(tree, cursor).map(id => tree.nodes[id].uci) };
}

export function inputChess(input) {
  if (!input || typeof input.fen !== 'string' || input.fen.length > 120 || !Array.isArray(input.moves) || input.moves.length > 1500) {
    throw new Error('Ungültige Stellung.');
  }
  const chess = new Chess(input.fen);
  for (const move of input.moves) playUci(chess, move);
  return chess;
}

export function annotatePv(fen, moves, max = 10) {
  const chess = new Chess(fen);
  const san = [];
  const uci = [];
  for (const entry of moves.slice(0, max)) {
    try {
      san.push(playUci(chess, entry).san);
      uci.push(entry);
    } catch {
      break;
    }
  }
  return { san, uci };
}

export function boardKey(fen) {
  return new Chess(fen).fen().split(' ').slice(0, 4).join(' ');
}

export function german(san) {
  return san?.replace(/^[KQRBN]/, s => ({ K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' })[s])
    .replace(/=([QRBN])/, (_, s) => '=' + ({ Q: 'D', R: 'T', B: 'L', N: 'S' })[s]) || '';
}

export function fromPgn(text, max = 100) {
  if (typeof text !== 'string' || !text.trim() || text.length > 12_000_000) throw new Error('Ungültige oder zu große PGN-Datei.');
  const games = [];
  for (const game of parsePgn(text.replace(/^\uFEFF/, '')).slice(0, max)) {
    if (game.headers.has('Variant') && !['standard', 'chess', 'normal'].includes(game.headers.get('Variant').toLowerCase())) continue;
    try {
      const tree = makeTree(game.headers.get('FEN') || START_FEN);
      let cursor = 0;
      // Follow each path once, undoing only when switching to another branch.
      const board = new Chess(tree.origin);
      let depth = 0;
      const stack = game.moves.children.map((node, ix) => ({ node, parent: 0, parentDepth: 0, main: ix === 0 })).reverse();
      while (stack.length) {
        const { node, parent, main, parentDepth } = stack.pop();
        while (depth > parentDepth) { depth--; board.undo(); }
        if (++depth > 1500) throw new Error('Partie zu lang.');
        const move = board.move(node.data.san);
        const id = tree.nodes.length;
        tree.nodes.push({ parent, uci: asUci(move), san: move.san, comments: node.data.comments, nags: node.data.nags });
        if (main) cursor = id;
        for (let ix = node.children.length - 1; ix >= 0; ix--) stack.push({ node: node.children[ix], parent: id, parentDepth: depth, main: main && ix === 0 });
      }
      if (cursor) games.push({ tree, cursor, headers: Object.fromEntries(game.headers), pgn: toPgn(tree, Object.fromEntries(game.headers)) });
    } catch {
      // A malformed game is skipped without taking down the rest of the import.
    }
  }
  if (!games.length) throw new Error('Keine gültige Partie im Standardschach gefunden.');
  return games;
}

export function toPgn(tree, headers = {}) {
  const result = /^(1-0|0-1|1\/2-1\/2|\*)$/.test(headers.Result) ? headers.Result : '*';
  const tags = { Event: 'Schachatelier', Site: '?', Date: '????.??.??', Round: '?', White: '?', Black: '?', ...headers, Result: result };
  if (tree.origin !== START_FEN) Object.assign(tags, { SetUp: '1', FEN: tree.origin });
  const tagText = Object.entries(tags).filter(([name]) => /^[A-Za-z0-9_]+$/.test(name))
    .map(([name, value]) => '[' + name + ' "' + String(value).replace(/[\r\n]/g, ' ').replace(/[\\"]/g, '\\$&') + '"]').join('\n');

  const children = new Map();
  tree.nodes.slice(1).forEach((node, index) => {
    if (!children.has(node.parent)) children.set(node.parent, []);
    children.get(node.parent).push(index + 1);
  });
  const moveText = (index, ply, first = false, includeSiblings = true) => {
    const node = tree.nodes[index];
    const white = ply % 2 === 0;
    const prefix = white ? (Math.floor(ply / 2) + 1) + '. ' : first ? (Math.floor(ply / 2) + 1) + '... ' : '';
    let line = prefix + node.san;
    if (node.nags?.length) line += ' ' + node.nags.map(nag => '$' + nag).join(' ');
    if (node.comments?.length) line += ' {' + node.comments.join(' ').replace(/[{}]/g, '') + '}';
    if (includeSiblings) {
      for (const sibling of (children.get(node.parent) || []).slice(1)) line += ' (' + moveText(sibling, ply, true, false) + ')';
    }
    const next = children.get(index)?.[0];
    return next ? line + ' ' + moveText(next, ply + 1) : line;
  };
  const [, color, , , , full] = tree.origin.split(' ');
  const first = children.get(0)?.[0];
  const moves = first ? moveText(first, (Number(full) - 1) * 2 + Number(color === 'b'), true) + ' ' : '';
  return tagText + '\n\n' + moves + result;
}

export function terminal(chess) {
  if (chess.isCheckmate()) return { text: 'Schachmatt', winner: chess.turn() === 'w' ? 'b' : 'w' };
  if (chess.isStalemate()) return { text: 'Patt', winner: null };
  if (chess.isInsufficientMaterial()) return { text: 'Remis · unzureichendes Material', winner: null };
  if (Number(chess.fen().split(' ')[4]) >= 150) return { text: 'Remis · 75-Züge-Regel', winner: null };
  // Chess.js tracks threefold repetition. Count the occurrences for automatic fivefold.
  if (chess.isThreefoldRepetition()) {
    const current = boardKey(chess.fen());
    const occurrences = 1 + chess.history({ verbose: true }).filter(move => boardKey(move.before) === current).length;
    if (occurrences >= 5) return { text: 'Remis · fünffache Wiederholung', winner: null };
  }
  return null;
}
