import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import { Worker } from 'node:worker_threads';
import { backup } from 'node:sqlite';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine, ENGINE_BUILD, engineOptions } from './engine.mjs';
import { Store, identity } from './database.mjs';
import { importPuzzleFile } from './puzzles.mjs';
import { Lichess } from './lichess.mjs';
import { WindowsVoice } from './voice.mjs';
import { tutorReply } from './tutor.mjs';
import { createTutorConnection } from './chatgpt.mjs';
import { inputChess, fromPgn, pathTo, positionInput, playUci, toPgn, UCI_MOVE } from '../chess/model.mjs';
import { consequence, candidateIdea } from '../training/session.mjs';
import { DEFAULT_SETTINGS } from '../training/library.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const enginePath = path.join(app.isPackaged ? process.resourcesPath : path.join(root, 'resources'), 'engine', 'stockfish.exe');
const analyzer = new Engine(enginePath);
const opponent = new Engine(enginePath);
const batch = new Engine(enginePath);
const feedbackEngine = new Engine(enginePath);
const voice = new WindowsVoice();
voice.notify = packet => progress('voice:event',packet);
let question;
let tutorPosition;
const LAB_MODES = new Set(['train', 'play', 'analysis', 'puzzle', 'blind', 'review']);
const FEEDBACK_MODES = new Set(['train', 'play', 'analysis']);
const PRACTICE_MODES = new Set(['train', 'play', 'blind']);
const WINDOW = { width: 1512, height: 980, minWidth: 970, minHeight: 710 };
const LOCAL_DB = 'schachatelier.sqlite';
let store, lichess, tutorConnection, window, currentAnalysis, currentBot, currentFeedback, batchAbort;
const testData = process.env.SCHACH_TEST_DATA;
app.setName('Schachatelier');
if (testData) app.setPath('userData', path.resolve(testData));

function validRequest(req, modes = LAB_MODES) {
  if (!req || !modes.has(req.mode)) throw new Error('Analyse ist in diesem Modus nicht verfügbar.');
  inputChess(req.input);
  return req;
}

function safeObject(value, maxLength) {
  if (!value || typeof value !== 'object' || JSON.stringify(value).length > maxLength) throw new Error('Ungültige lokale Daten.');
  return value;
}

function readToken() {
  const blob = store.read('lichess-token');
  if (!blob || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(blob, 'base64')); }
  catch { return ''; }
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, arg) => {
    if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('Dieser Aufruf ist außerhalb des Atelier-Fensters nicht verfügbar.');
    }
    return fn(arg, event);
  });
}

function progress(channel, payload) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
}

function normalizedError(error) {
  return typeof error?.message === 'string' ? error.message : 'Der Vorgang konnte nicht abgeschlossen werden.';
}

async function analyze({ input, settings, restricted, signal, onProgress }, lane = analyzer) {
  const options = engineOptions(settings);
  const key = 'engine:' + identity(JSON.stringify({ engine: ENGINE_BUILD, schema: 2, input, options, restricted }));
  if (signal?.aborted) throw new Error('Analyse abgebrochen.');
  const cached = store.cached(key);
  if (cached) return { ...cached.value, cached: true };
  const result = await lane.search(input, options, { signal, onProgress, restricted });
  if (result.lines.length || result.terminal) store.cache(key, result);
  return result;
}

function positionKey({ fen, moves }) {
  return fen + '|' + moves.join(' ');
}

function scoreNumber(score) {
  if (!score) return null;
  if (score.type === 'mate') return Math.sign(score.value) * (1800 - Math.min(Math.abs(score.value), 30));
  return Math.max(-1700, Math.min(1700, score.value));
}

async function compare(input, played, signal, engine = batch) {
  const chess = inputChess(input);
  const settings = { limit: 'time', engineTime: 230, multiPv: 2, threads: 2, hash: 32 };
  const before = await analyze({ input, settings, signal }, engine);
  if (!before.lines.length) return null;
  const best = before.lines[0];
  const playedLine = before.lines.find(line => line.uci[0] === played)
    || (await analyze({ input, settings: { ...settings, multiPv: 1 }, restricted: [played], signal }, engine)).lines[0];
  const expected = scoreNumber(best.score), actual = scoreNumber(playedLine?.score);
  if (actual === null || expected === null) return null;
  const san = chess.moves({ verbose: true }).find(m => m.from + m.to + (m.promotion || '') === played)?.san;
  return { loss: Math.max(0, (chess.turn() === 'w' ? 1 : -1) * (expected - actual)), before, playedLine, san, played };
}

async function reviewGame(id, color, full) {
  if (batchAbort) throw new Error('Eine Partieanalyse läuft bereits.');
  const game = store.game(id);
  if (!game) throw new Error('Partie nicht gefunden.');
  const controller = new AbortController();
  batchAbort = controller;
  try {
    const ids = pathTo(game.tree, game.cursor);
    const bound = full ? ids.length : Math.min(ids.length, 32);
    const annotations = [];
    for (let ix = 0; ix < bound; ix++) {
      if (controller.signal.aborted) throw new Error('Partieanalyse abgebrochen.');
      const node = game.tree.nodes[ids[ix]];
      const input = positionInput(game.tree, node.parent);
      const side = inputChess(input).turn();
      const result = await compare(input, node.uci, controller.signal);
      if (result) {
        const { loss, before, playedLine } = result;
        annotations.push({ id: ids[ix], parent: node.parent, side, loss, position: before, playedLine, played: node.uci });
        if (loss >= 90 && (color === 'both' || color === side) && before.lines[0]?.uci?.length) {
          const key = 'mistake:' + game.id + ':' + ids[ix];
          if (!store.read(key)) {
            store.attempt({
              id: key, kind: 'partiefehler', topic: game.headers.Opening || 'Eigene Partie', outcome: 'miss',
              payload: { input, best: [before.lines[0].uci[0]], gameId: game.id, cursor: node.parent, played: node.uci, source: 'Partieanalyse' },
              frequency: 'normal',
            });
            store.write(key, true);
          }
        }
      }
      progress('game:progress', { id, done: ix + 1, total: bound });
    }
    // Rechecking the opening must not discard the rest of an existing analysis.
    annotations.push(...(game.annotations || []).slice(bound));
    store.saveGame({ ...game, analyzed: true, annotations });
    return { annotations, complete: bound === ids.length };
  } finally { batchAbort = null; }
}

let puzzleImportActive = false;
async function importPuzzles() {
  if (puzzleImportActive) throw new Error('Ein Aufgabenimport läuft bereits.');
  puzzleImportActive = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      properties: ['openFile'], filters: [{ name: 'Lichess-Puzzle-Export', extensions: ['csv', 'zst'] }],
    });
    if (canceled) return { canceled: true };
    return await importPuzzleFile(store, filePaths[0], row => progress('puzzle:progress', row));
  } finally { puzzleImportActive = false; }
}

// Count the complete puzzle catalogue without blocking the board.
let census;
function catalogCount() {
  if (store.puzzleCount != null) return store.puzzleCount;
  if (census) return census;
  census = new Promise((resolve,reject) => {
    const worker = new Worker(`
      const {workerData,parentPort}=require('node:worker_threads');
      const {DatabaseSync}=require('node:sqlite');
      const db=new DatabaseSync(workerData,{readOnly:true});
      const n=db.prepare('SELECT COUNT(*) AS n FROM puzzles').get().n;
      db.close(); parentPort.postMessage(n);
    `, {eval:true, workerData:path.join(app.getPath('userData'),LOCAL_DB)});
    worker.once('message', n => { if (!puzzleImportActive) store.puzzleCount=n; resolve(n); });
    worker.once('error', reject);
  }).finally(()=>{census=null;});
  return census;
}
function register() {
  handle('app:catalog', catalogCount);
  handle('app:bootstrap', () => ({
    settings: { ...DEFAULT_SETTINGS, ...store.read('settings', {}) },
    draft: store.read('draft'), repertoire: store.read('repertoire', []), chat: store.read('chat', []), stats: store.statistics(true),
    games: [], reviews: store.reviewList(), account: store.read('lichess-account'),
  }));
  handle('app:settings', value => store.write('settings', safeObject(value, 16_000)));
  handle('app:draft', value => store.write('draft', safeObject(value, 3_000_000)));
  handle('app:chat', value => store.write('chat', safeObject(value, 200_000)));
  handle('app:repertoire', value => store.write('repertoire', safeObject(value, 200_000)));
  handle('app:backup', async () => {
    const selected = await dialog.showSaveDialog(window, { defaultPath: 'Schachatelier-Backup.sqlite', filters: [{ name: 'SQLite', extensions: ['sqlite'] }] });
    if (selected.canceled || !selected.filePath) return false;
    await backup(store.db, selected.filePath);
    return true;
  });
  handle('engine:status', async () => {
    try { await stat(enginePath); return { name: ENGINE_BUILD, available: true }; }
    catch { return { name: ENGINE_BUILD, available: false }; }
  });
  handle('engine:analyze', async req => {
    validRequest(req);
    currentAnalysis?.abort();
    const controller = new AbortController();
    currentAnalysis = controller;
    try {
      const key = positionKey(req.input);
      const remember = result => {
        if (result.depth >= 7 && result.lines.length) tutorPosition = { key, result };
      };
      const result = await analyze({ ...req, restricted: undefined, signal: controller.signal, onProgress: result => {
        remember(result);
        progress('engine:progress', { id: req.id, result });
      } });
      remember(result);
      return result;
    } catch (error) {
      if (controller.signal.aborted) return { cancelled: true };
      throw error;
    } finally { if (currentAnalysis === controller) currentAnalysis = null; }
  });
  handle('engine:cancel', () => { currentAnalysis?.abort(); });
  handle('engine:feedback', async req => {
    validRequest(req, FEEDBACK_MODES);
    if (typeof req.played !== 'string') throw new Error('Zug fehlt.');
    playUci(inputChess(req.input), req.played);
    currentFeedback?.abort();
    const controller = new AbortController();
    currentFeedback = controller;
    try {
      const result = await compare(req.input, req.played, controller.signal, feedbackEngine);
      if (!result) return null;
      const best = result.before.lines[0];
      return { loss: result.loss, played: result.playedLine.san, best: best.san,
        bestUci: best.uci, playedUci: result.playedLine.uci, score: result.playedLine.score, before: best.score };
    } catch (error) {
      if (controller.signal.aborted) return null;
      throw error;
    } finally { if (currentFeedback === controller) currentFeedback = null; }
  });
  handle('engine:play', async req => {
    validRequest(req, PRACTICE_MODES);
    currentBot?.abort();
    const controller = new AbortController();
    currentBot = controller;
    try {
      return await opponent.search(req.input, engineOptions(req.settings, true), {
        signal: controller.signal, restricted: Array.isArray(req.restricted) ? req.restricted.filter(move => UCI_MOVE.test(move)).slice(0, 20) : [],
      });
    } catch (error) {
      if (controller.signal.aborted) return { cancelled: true };
      throw error;
    } finally { if (currentBot === controller) currentBot = null; }
  });
  handle('engine:cancel-play', () => { currentBot?.abort(); });
  handle('tutor:status', () => tutorConnection.status());
  handle('tutor:connect', () => tutorConnection.connect());
  handle('tutor:cancel-connect', () => tutorConnection.cancel());
  handle('tutor:disconnect', () => tutorConnection.disconnect());
  handle('tutor:usage', () => tutorConnection.manageUsage());
  handle('voice:cut', () => voice.cut());
  handle('tutor:cancel', id => { if (question?.id === id) question.abort(); });
  handle('voice:listen', () => voice.run('listen'));
  handle('voice:speak', ({ text } = {}) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 1500) throw new Error('Ungültiger Sprachtext.');
    return voice.run('speak', text);
  });
  handle('voice:stop', () => voice.stop());
  handle('tutor:ask', async ({ id, text, input, mode, settings, history = [], compareMove = false, userSide }) => {
    validRequest({ input, mode }, LAB_MODES);
    if (typeof text !== 'string' || !text.trim() || text.length > 2000) throw new Error('Schreibe eine Frage mit maximal 2.000 Zeichen.');
    question?.abort();
    const controller = question = Object.assign(new AbortController(), { id });
    const { signal } = controller;
    const analysis = tutorPosition?.key === positionKey(input) ? tutorPosition.result
      : await analyze({ input, signal, settings: { ...settings, limit: 'time', multiPv: 2, engineTime: 155 } }, feedbackEngine);
    let comparison;
    if ((compareMove || /\b(?:mein(?:en|em)?|letzt\w*)\s+zug\b/iu.test(text)) && input.moves.length) {
      const history = inputChess(input).history({ verbose: true });
      const last = mode === 'analysis' || !userSide ? history.length - 1 : history.findLastIndex(move => move.color === userSide);
      const previous = { ...input, moves: input.moves.slice(0, last) };
      const result = last >= 0 ? await compare(previous, input.moves[last], signal, feedbackEngine) : null;
      if (result) comparison = { idee:candidateIdea(previous,result.before.lines[0]?.uci?.[0]), folge:consequence(previous,result.playedLine.uci), gespielt: result.san, verlust: result.loss, bessereLinien: result.before.lines.map(line => line.san), gespielteLinie: result.playedLine?.san };
    }
    signal.throwIfAborted();
    return tutorReply({ text, signal, input, analysis, comparison, provider: settings?.tutorProvider, history, connection: tutorConnection,
      detailed: settings?.tutorDetail === 'detailed',
      onPreview: hint => progress('tutor:preview', { id, hint }) });
  });
  handle('game:import', async ({ text } = {}) => {
    let source = text;
    if (!source) {
      const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Partien', extensions: ['pgn', 'txt'] }] });
      if (result.canceled) return { games: store.listGames(), imported: 0 };
      if ((await stat(result.filePaths[0])).size > 12_000_000) throw new Error('Die PGN-Datei ist größer als 12 MB.');
      source = await readFile(result.filePaths[0], 'utf8');
    }
    const games = fromPgn(source);
    const id = games.map(game => store.saveGame({ ...game, source: 'PGN' }))[0];
    return { games: store.listGames(), imported: games.length, first: store.game(id) };
  });
  handle('game:search', query => store.listGames(String(query || '').slice(0,200)));
  handle('game:load', id => store.game(String(id)));
  handle('game:save', game => {
    safeObject(game, 3_000_000);
    const pgn = toPgn(game.tree, game.headers);
    fromPgn(pgn, 1);
    const id = store.saveGame({ ...game, pgn, source: 'Atelier' });
    return { id, games: store.listGames() };
  });
  handle('game:export', async game => {
    safeObject(game, 3_000_000);
    const result = await dialog.showSaveDialog(window, { defaultPath: 'Schachatelier.pgn', filters: [{ name: 'PGN', extensions: ['pgn'] }] });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, toPgn(game.tree, game.headers), 'utf8');
    return true;
  });
  handle('game:review', ({ id, color, full }) => reviewGame(id, color, full));
  handle('game:cancel-review', () => { batchAbort?.abort(); });
  let puzzleController;
  handle('puzzle:next', filter => {
    puzzleController?.abort();
    puzzleController = new AbortController();
    return store.findPuzzle(filter,puzzleController.signal);
  });
  handle('puzzle:cancel', () => puzzleController?.abort());
  handle('puzzle:import', () => importPuzzles());
  handle('review:add', attempt => {
    safeObject(attempt, 60_000);
    if (typeof attempt.id !== 'string' || !['independent', 'assisted', 'miss'].includes(attempt.outcome)) throw new Error('Ungültiger Trainingsversuch.');
    return { next: store.attempt(attempt), reviews: store.reviewList(), stats: store.statistics(true) };
  });
  handle('review:get', () => ({ games:store.listGames(), reviews: store.reviewList(), stats: store.statistics(true) }));
  handle('lichess:token-page', () => shell.openExternal('https://lichess.org/account/oauth/token'));
  handle('lichess:connect', async ({ token }) => {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_]{8,512}$/.test(token)) throw new Error('Bitte gib einen gültigen Lichess-API-Token ein.');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Der geschützte Windows-Speicher ist nicht verfügbar.');
    const previous = store.read('lichess-token');
    store.write('lichess-token', safeStorage.encryptString(token).toString('base64'));
    try { return await lichess.profile(); }
    catch (error) { store.write('lichess-token', previous); throw error; }
  });
  handle('lichess:disconnect', () => { store.write('lichess-token', null); store.write('lichess-account', null); });
  handle('lichess:sync', ({ count }) => lichess.sync(count));
  handle('lichess:explore', args => {
    const chess = inputChess(args.input);
    if (!['lichess', 'masters'].includes(args.source)) throw new Error('Ungültige Datenquelle.');
    return lichess.explorer({ ...args, fen: chess.fen() });
  });
}

function createWindow() {
  window = new BrowserWindow({
    ...WINDOW, show: false, title: 'Schachatelier', backgroundColor: '#141619', autoHideMenuBar: true,
    webPreferences: { preload: path.join(root, 'src', 'main', 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true,
      backgroundThrottling: !testData },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => { event.preventDefault(); });
  // Keep the synthetic test profile off the desktop and away from real input.
  if (!testData) window.once('ready-to-show', () => window.show());
  let lastRestart = 0;
  window.webContents.on('render-process-gone', (_, details) => {
    voice.stop(); question?.abort();
    if (details.reason === 'clean-exit' || !window || window.isDestroyed()) return;
    if(Date.now()-lastRestart > 30000) {
      lastRestart = Date.now();
      window.webContents.reload();
    } else if(!testData) dialog.showErrorBox('Schachatelier','Das Brett konnte nicht neu geladen werden. Schließe das Fenster und öffne das Atelier erneut.');
  });
  window.on('closed', () => { question?.abort(); voice.stop(); window = null; });
  void window.loadFile(path.join(root, 'dist', 'index.html'), process.argv.includes('--settings')
    ? { query: { settings: '1' } } : undefined).catch(error => {
    dialog.showErrorBox('Schachatelier', normalizedError(error));
  });
}

if (!testData && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    const userData = app.getPath('userData');
    await mkdir(userData, { recursive: true });
    store = new Store(path.join(userData, LOCAL_DB));
    lichess = new Lichess(store, readToken);
    tutorConnection = createTutorConnection({ userData, storage: safeStorage, openExternal: url => shell.openExternal(url) });
    register();
    createWindow();
  }).catch(error => { dialog.showErrorBox('Schachatelier', normalizedError(error)); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    tutorConnection?.cancel();
    voice.stop();
    currentAnalysis?.abort();
    currentBot?.abort();
    currentFeedback?.abort();
    batchAbort?.abort();
    analyzer.close(); opponent.close(); batch.close(); feedbackEngine.close(); store?.close();
  });
}
