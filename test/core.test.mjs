import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { Lichess } from '../src/main/lichess.mjs';
import { importPuzzleFile } from '../src/main/puzzles.mjs';
import { Chess } from 'chess.js';
import { addMove, fromPgn, makeTree, playUci, positionAt, START_FEN, terminal, toPgn } from '../src/chess/model.mjs';
import { engineOptions, parseInfo } from '../src/main/engine.mjs';
import { Store, preparePuzzle } from '../src/main/database.mjs';
import { buildLine, OPENINGS, openingChoices, pickWeighted, schedule, STARTER_PUZZLES } from '../src/training/library.mjs';

test('Legale Rochade, En passant und Unterverwandlung werden korrekt übernommen', () => {
  const castle = buildLine('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O');
  assert.equal(positionAt(castle.tree, castle.cursor).get('f1').type, 'r');
  const passant = buildLine('e4 h5 e5 d5 exd6');
  assert.equal(positionAt(passant.tree, passant.cursor).get('d5'), undefined);
  const position = makeTree('7k/P7/8/8/8/8/8/7K w - - 0 1');
  const under = addMove(position, 0, 'a7a8n');
  assert.equal(positionAt(under.tree, under.cursor).get('a8').type, 'n');
  assert.throws(() => addMove(makeTree(), 0, 'e2e5'));
});

test('Matt, Patt und fünffache Wiederholung haben eigene Endzustände', () => {
  const mate = buildLine('f3 e5 g4 Qh4#');
  assert.equal(terminal(positionAt(mate.tree, mate.cursor)).winner, 'b');
  assert.equal(terminal(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).text, 'Patt');
  const repetition = buildLine(Array(4).fill('Nf3 Nf6 Ng1 Ng8').join(' '));
  assert.match(terminal(positionAt(repetition.tree, repetition.cursor)).text, /Wiederholung/);
});

test('PGN-Varianten und Kommentare bleiben beim Export und erneuten Import erhalten', () => {
  const pgn = '[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n1. e4 e5 (1... c5 {Sizilianisch} 2. Nf3) 2. Nf3 Nc6 1-0';
  const [game] = fromPgn(pgn);
  const [copy] = fromPgn(toPgn(game.tree, game.headers));
  assert.deepEqual(copy.tree, game.tree);
  assert.equal(positionAt(copy.tree, copy.cursor).get('c6').type, 'n');
});

test('Stockfish-Scores werden auf Weiß normalisiert und Grenzen bleiben unverwendet', () => {
  const row = parseInfo('info depth 11 seldepth 15 multipv 1 score cp 91 wdl 15 23 62 nodes 21 pv e7e5', 'b');
  assert.deepEqual(row.score, { type: 'cp', value: -91 });
  assert.deepEqual(row.wdl, [62, 23, 15]);
  assert.equal(parseInfo('info depth 9 multipv 1 score cp 20 lowerbound pv e2e4', 'w'), null);
  assert.equal(engineOptions({ threads: 400, elo: 200 }, true).threads, 8);
});

test('Alle mitgelieferten Eröffnungszweige sind legal und Gewichte ändern den Gegnerzug', () => {
  for (const opening of Object.values(OPENINGS)) for (const line of opening.lines) assert.doesNotThrow(() => buildLine(line.moves));
  const setup = buildLine('e4 e5 Nf3 Nc6 Bc4');
  const choices = openingChoices('italian', positionAt(setup.tree, setup.cursor), { plies: 10, weights: { 'Giuoco Piano': 0 } });
  assert.equal(choices.length, 2);
  assert.equal(pickWeighted(choices, () => 0), 'g8f6');
  assert.equal(pickWeighted(choices, () => 0.999), 'f8e7');
});

test('Mitgelieferte Lichess-Aufgaben halten Einleitungszug und Lösung auseinander', () => {
  for (const source of STARTER_PUZZLES) {
    const puzzle = preparePuzzle(source);
    assert.equal(puzzle.tree.nodes[puzzle.cursor].uci, source.moves.split(' ')[0]);
    const chess = positionAt(puzzle.tree, puzzle.cursor);
    for (const move of puzzle.solution) assert.doesNotThrow(() => playUci(chess, move));
  }
});

test('SQLite speichert Lösungsversuche und führt die Abfrage nach Eröffnung und Motiv aus', () => {
  const store = new Store(':memory:');
  try {
    assert.equal(store.puzzle({ opening: 'Italian_Game', theme: 'mate' }).id, '00sHx');
    assert.equal(store.puzzle({ min: 3150 }), undefined);
    const attempt = { id: 'ref', kind: 'abruf', topic: 'Italienisch', payload: { input: { fen: START_FEN, moves: [] } } };
    store.attempt({ ...attempt, outcome: 'miss' });
    store.attempt({ ...attempt, outcome: 'independent' });
    assert.equal(store.statistics().breakdown[0].independent, 1);
    assert.equal(store.reviewList()[0].box, 1);
    assert.ok(schedule({ box: 1 }, 'independent', 'relaxed', 0).due > schedule({ box: 1 }, 'independent', 'intensive', 0).due);
  } finally { store.close(); }
});

test('Lichess-Archive verarbeiten überspringbare und aufeinanderfolgende Zstandard-Frames', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-catalog-'));
  const file = join(dir, 'lichess.csv.zst');
  const lines = ['frameA', 'frameB'].map(id =>
    [id, START_FEN, 'e2e4 e7e5', 1337, 75, 90, 42, 'fork', '', 'Italian_Game', ''].join(',') + '\n');
  const skip = Buffer.from('502a4d180400000000000000', 'hex');
  await writeFile(file, Buffer.concat([skip, ...lines.map(line => zstdCompressSync(Buffer.from(line)))]));
  const store = new Store(':memory:');
  try {
    assert.deepEqual(await importPuzzleFile(store, file), { imported: 2, skipped: 0 });
    assert.equal(store.statistics().puzzleCount, STARTER_PUZZLES.length + 2);
    const puzzle = store.puzzle({ min: 1337, max: 1337, theme: 'fork', opening: 'Italian_Game' });
    assert.deepEqual(puzzle.solution, ['e7e5']);
  } finally { store.close(); }
});

test('Lichess startet bei den neuesten Standardpartien und synchronisiert anschließend ab dem letzten Spiel', async t => {
  const store = new Store(':memory:');
  store.write('lichess-account', { username: 'test-player' });
  const lichess = new Lichess(store, () => 'synthetic-read-only-token');
  const requests = [];
  const game = (id, createdAt, status = 'resign') => ({
    id, createdAt, status, variant: 'standard', pgn: '[Result "1-0"]\n\n1. e4 e5 1-0',
  });
  t.mock.method(globalThis, 'fetch', async (resource, options) => {
    const url = new URL(resource);
    assert.equal(options.headers.Authorization, 'Bearer synthetic-read-only-token');
    if (url.pathname.endsWith('/rating-history')) return Response.json([{ name: 'Rapid', points: [[2026, 11, 1, 1500]] }]);
    requests.push(url.searchParams);
    const rows = requests.length === 1 ? [game('recent', 2000), game('older', 1000), game('ongoing', 3000, 'started')] : [game('newest', 4000)];
    return new Response(rows.map(row => JSON.stringify(row)).join('\n'));
  });
  try {
    assert.equal((await lichess.sync(250)).imported, 2);
    assert.equal(requests[0].get('sort'), 'dateDesc');
    assert.equal(requests[0].get('ongoing'), 'false');
    assert.deepEqual(store.listGames().map(row => row.id), ['lichess:recent', 'lichess:older']);
    assert.equal((await lichess.sync(250)).imported, 1);
    assert.equal(requests[1].get('sort'), 'dateAsc');
    assert.equal(requests[1].get('since'), '2001');
    assert.equal(store.statistics().lichessGames, 3);
    assert.equal(store.statistics().ratings[0].name, 'Rapid');
  } finally { store.close(); }
});

test('Gezielter Abruf schränkt die erlaubte Variante auf die gewählte Linie ein', () => {
  const opening = OPENINGS.italian;
  const branch = opening.lines.find(row => row.name === 'Zweispringerspiel');
  const start = buildLine('e4 e5 Nf3 Nc6 Bc4');
  const choices = openingChoices('italian', positionAt(start.tree,start.cursor), { plies: 10, line: branch.name, weights: { [branch.name]: 0 } });
  assert.deepEqual(choices.map(c => c.uci), ['g8f6']);
});

test('Ältere Blindkarten erhalten ihre Stellung und bleiben lösbar', () => {
  const store = new Store(':memory:');
  try {
    store.attempt({ id: 'blind:wN:' + START_FEN, kind: 'visualisierung', topic: 'Weiß · Springer', outcome: 'miss', payload: { expected: ['b1','g1'] } });
    store.attempt({ id: 'rekonstruktion:' + START_FEN, kind: 'visualisierung', topic: 'Komplette Stellung', outcome: 'miss', payload: {} });
    store.attempt({ id: 'blind:bad', kind: 'visualisierung', topic: 'Defekt', outcome: 'miss', payload: {} });
    store.db.exec('UPDATE reviews SET due=0');
    assert.equal(store.statistics().due,2);
    assert.deepEqual(store.reviewList(true).map(row => row.payload.input.fen), [START_FEN, START_FEN]);
    assert.equal(store.statistics().breakdown.reduce((n,r) => n+r.attempts,0),3);
  } finally { store.close(); }
});

test('Wiederholter Import derselben Partie erhält die Analyse', () => {
  const store = new Store(':memory:');
  try {
    const [game] = fromPgn('1. e4 e5 *');
    const id = store.saveGame({ ...game, analyzed: true, annotations: [{ id: 1 }] });
    store.saveGame(game);
    assert.equal(store.game(id).annotations[0].id,1);
  } finally { store.close(); }
});

test('Verschachtelte Verzweigungen bleiben beim schnellen PGN-Import voneinander unabhängig', () => {
  const [game] = fromPgn('1. e4 (1. d4 d5 (1... Nf6 2. c4) 2. c4) e5 (1... c5 2. Nf3) 2. Nf3 Nc6 *');
  assert.deepEqual(positionAt(game.tree,game.cursor).history(),['e4','e5','Nf3','Nc6']);
  assert.deepEqual(positionAt(game.tree,game.tree.nodes.length-1).history(),['d4','Nf6','c4']);
  assert.deepEqual(fromPgn(game.pgn)[0].tree,game.tree);
});

test('Partiensuche findet auch ältere Einträge jenseits der ersten 200', () => {
  const store = new Store(':memory:');
  try {
    for(let i=1;i<=240;i++) store.saveGame({ id:'archiv'+i, headers:{White:'Spieler '+i,Black:'Gegner'},playedAt:i });
    assert.equal(store.listGames().length,200);
    assert.deepEqual(store.listGames('sPIELer 30').map(row=>row.id),['archiv30']);
  } finally {store.close();}
});

test('Seltene Puzzletreffer erlauben Abbruch und weitere Anfragen zwischen Datenbankseiten', async () => {
  const store = new Store(':memory:');
  try {
    store.db.exec('UPDATE puzzles SET rowid=rowid+200000');
    const control = new AbortController();
    setImmediate(() => control.abort());
    assert.equal(await store.findPuzzle({theme:'unbekannt'},control.signal),undefined);
    assert.equal(control.signal.aborted,true);
    assert.equal((await store.findPuzzle({opening:'Italian_Game',theme:'mate'})).id,'00sHx');
    assert.equal(await store.findPuzzle({opening:'Italian_Game',theme:'mate',exclude:'00sHx'}),undefined);
  } finally {store.close();}
});

test('Das Zugfeedback benennt belegtes Matt und prüft die tatsächliche geschlagene Figur', async () => {
  const {consequence,summarize} = await import('../src/training/session.mjs');
  const start = {fen:START_FEN,moves:['f2f3','e7e5']};
  assert.equal(consequence(start,['g2g4','d8h4']),'Erlaubt Matt mit Dh4#');
  assert.match(consequence(start,['d2d4','e5d4']),/Bauern auf d4/);
  assert.deepEqual(summarize([{loss:150},{loss:10},{}]),{count:2,errors:1,average:80});
});

test('Mattwerte verfälschen den Centipawn-Schnitt nicht, fällige Wiederholungen haben Vorrang', async () => {
  const {summarize,practiceSet} = await import('../src/training/session.mjs');
  assert.deepEqual(summarize([{loss:1740,score:{type:'mate',value:1}},{loss:16}]),{count:2,errors:1,average:16});
  const card = (id,due,box) => ({id,box,due,payload:{input:{fen:id,moves:[]},best:['e2e4']}});
  assert.deepEqual(practiceSet([card('b',200,0),card('a',90,3),card('c',210,1),card('b',220,0)],100).map(row=>row.id),['a','b']);
});

import { identifyOpening, safeDraft, spokenQuestion, overview } from '../src/training/position.mjs';

test('Ponziani ab c3 und spätere Abweichungen bleiben von Italienisch getrennt',()=>{
  const past='e4 e5 Nf3 Nc6'.split(' ');
  assert.equal(identifyOpening(past),null);
  assert.equal(identifyOpening([...past,'Bc4']),'italian');
  assert.equal(identifyOpening([...past,'c3','Nge7','d4','Ng6','dxe5','Be7']),'ponziani');
  assert.equal(identifyOpening([...past,'c3'],'not-start'),null);
  assert.equal(identifyOpening([...past,'Bb5']),'spanish');
  for(const [,o] of Object.entries(OPENINGS))for(const line of o.lines)
    assert.equal(buildLine(line.moves).tree.nodes.length,line.moves.split(' ').length+1);
});
test('Stellungsurteil ist aus Sicht von Weiß korrekt, auch bei Matt für Schwarz',()=>{
  assert.equal(overview({type:'cp',value:8}),'Ausgeglichen');
  assert.equal(overview({type:'cp',value:-114}),'Schwarz steht besser');
  assert.equal(overview({type:'mate',value:-1}),'Schwarz setzt in 1 matt');
  assert.equal(overview({type:'cp',value:80}),'Leichter Vorteil für Weiß');
});
test('Wiederanlauf prüft unvollständige Altstände und fehlende Übung vor dem Rendern',()=>{
  const {tree,cursor}=buildLine('e4 e5');
  const draft={tree,tip:cursor,cursor,mode:'train'};
  assert.equal(safeDraft(draft),true);
  for(const delta of [{mode:'puzzle'},{mode:'review'},{options:{opening:'unknown'}},{tip:10},{lastFeedback:{}}])
    assert.equal(safeDraft({...draft,...delta}),false);
});
test('Spracherkennung korrigiert nur die konkrete Verwechslung im Schachkontext',()=>{
  assert.equal(spokenQuestion('Was ist der beste zog?'),'Was ist der beste Zug?');
  assert.equal(spokenQuestion('Warum zog Schwarz den Turm?'),'Warum zog Schwarz den Turm?');
});
test('Tagesverlauf trennt erfolgreiche, unterstützte und verfehlte Versuche',()=>{
  const store=new Store(':memory:');
  try {
    for(const outcome of ['miss','assisted','independent'])store.attempt({id:'timeline',kind:'abruf',topic:'Test',payload:{},outcome});
    const day=store.statistics().daily.at(-1);
    assert.deepEqual([day.attempts,day.assisted,day.independent],[3,1,1]);
  } finally {store.close()}
});
test('Der Start zählt große Offline-Kataloge nicht auf dem UI-Thread',()=>{
  const store=new Store(':memory:');
  try {
    store.db.prepare("UPDATE puzzles SET rowid=70000 WHERE rowid=1").run();
    assert.equal(store.statistics(true).puzzleCount,null);
    assert.equal(store.statistics().puzzleCount,4);
    assert.equal(store.statistics(true).puzzleCount,4);
  }finally{store.close()}
});

import {candidateIdea} from '../src/training/session.mjs';
test('Die Alternative d5 in der Ponziani-Stellung benennt den Angriff auf c6',()=>{
  const moves=['e2e4','e7e5','g1f3','b8c6','c2c3','g8e7','d2d4','e7g6'];
  assert.equal(candidateIdea({fen:START_FEN,moves},'d4d5'),'d5 greift den Springer auf c6 an.');
});
