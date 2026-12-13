import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { annotatePv, inputChess, terminal, UCI_MOVE } from '../chess/model.mjs';

export const ENGINE_BUILD = 'Stockfish 19';
const CANCELLED = () => Object.assign(new Error('Analyse abgebrochen.'), { name: 'AbortError' });
const integer = (value, min, max, fallback) => Number.isInteger(Number(value))
  ? Math.max(min, Math.min(max, Number(value))) : fallback;

export function engineOptions(settings = {}, play = false) {
  return {
    threads: integer(settings.threads, 1, 8, 2),
    hash: integer(settings.hash, 16, 512, 32),
    multiPv: play ? 1 : integer(settings.multiPv, 1, 5, 3),
    depth: integer(settings.depth, 6, 24, 14),
    time: integer(settings.engineTime, 100, 8000, 450),
    limit: play || settings.limit !== 'depth' ? 'time' : 'depth',
    elo: integer(settings.elo, 700, 3190, 1400),
    wdl: !play && settings.wdl === true,
    play,
  };
}

export function parseInfo(line, pov) {
  const match = /^info depth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+)(?: (upperbound|lowerbound))?/.exec(line);
  const pv = /\bpv (.+)$/.exec(line)?.[1]?.split(/\s+/).filter(move => UCI_MOVE.test(move));
  if (!match || match[5] || !pv?.length) return null;
  const wdl = /\bwdl (\d+) (\d+) (\d+)/.exec(line)?.slice(1).map(Number);
  return {
    depth: Number(match[1]), rank: Number(match[2]),
    score: { type: match[3], value: Number(match[4]) * (pov === 'w' ? 1 : -1) },
    moves: pv,
    wdl: wdl && (pov === 'w' ? wdl : [...wdl].reverse()),
  };
}

export class Engine {
  constructor(binary) {
    this.binary = binary;
    this.tail = Promise.resolve();
  }

  search(input, options, { signal, onProgress, restricted } = {}) {
    clearTimeout(this.idle);
    const job = this.tail.then(() => this.run(input, options, signal, onProgress, restricted));
    const tail = job.catch(() => {});
    this.tail = tail;
    tail.then(() => {
      if (this.tail !== tail || !this.process) return;
      this.idle = setTimeout(() => this.close(), 60_000).unref();
    });
    return job;
  }

  async start() {
    if (this.process) return;
    const process = spawn(this.binary, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.process = process;
    this.config = new Map();
    const readline = createInterface({ input: process.stdout });
    readline.on('line', line => { if (this.process === process) this.current?.line(line.trim()); });
    const gone = (error) => {
      if (this.process !== process) return;
      this.process = null;
      this.current?.fail(error);
    };
    process.on('error', () => gone(new Error('Stockfish konnte nicht gestartet werden.')));
    process.on('exit', () => gone(new Error('Stockfish wurde beendet.')));
    process.stdin.on('error', () => gone(new Error('Verbindung zu Stockfish verloren.')));
    await this.exchange('uci', line => line === 'uciok', 12_000);
    await this.exchange('isready', line => line === 'readyok', 12_000);
  }

  exchange(command, done, timeout, { observe, signal } = {}) {
    return new Promise((resolve, reject) => {
      let timer;
      const stop = () => this.process?.stdin.write('stop\n');
      const finish = (error, line) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        this.current = null;
        if (error || signal?.aborted) reject(error || CANCELLED());
        else resolve(line);
      };
      this.current = {
        line: line => {
          try {
            observe?.(line);
            if (done(line)) finish(null, line);
          } catch (error) {
            finish(error);
          }
        },
        fail: error => finish(error),
      };
      timer = setTimeout(() => {
        finish(new Error('Stockfish hat nicht rechtzeitig geantwortet.'));
        this.close();
      }, timeout);
      if (!this.process) {
        finish(new Error('Stockfish ist nicht verfügbar.'));
        return;
      }
      signal?.addEventListener('abort', stop, { once: true });
      this.process.stdin.write(command + '\n');
      if (signal?.aborted) stop();
    });
  }

  async run(input, options, signal, onProgress, restricted) {
    if (signal?.aborted) throw CANCELLED();
    const chess = inputChess(input);
    const fen = chess.fen();
    const pov = chess.turn();
    const finished = terminal(chess);
    if (finished) return { fen, depth: 0, lines: [], best: null, terminal: finished, engine: ENGINE_BUILD };
    const elapsedStart = performance.now();

    await this.start();
    if (signal?.aborted) throw CANCELLED();
    const set = [
      ['Threads', options.threads], ['Hash', options.hash], ['MultiPV', options.multiPv],
      ['UCI_ShowWDL', options.wdl], ['UCI_LimitStrength', options.play && options.elo >= 1320],
      ['UCI_Elo', Math.max(options.elo, 1320)], ['Skill Level', options.play && options.elo < 1320 ? Math.max(0, Math.round((options.elo - 700) / 140)) : 20],
    ];
    // Reapplying Threads and Hash reallocates the engine's working memory.
    const changed = set.filter(([name,value]) => this.config.get(name) !== value);
    if (changed.length) await this.exchange(changed.map(([name, value]) => 'setoption name ' + name + ' value ' + value).join('\n') + '\nisready',
      line => line === 'readyok', 12_000);
    for (const [name,value] of changed) this.config.set(name,value);
    if (signal?.aborted) throw CANCELLED();
    const legal = new Set(chess.moves({ verbose: true }).map(move => move.from + move.to + (move.promotion || '')));
    const rootMoves = (restricted || []).filter(move => legal.has(move));
    const maxPv = Math.min(rootMoves.length || legal.size, options.multiPv);
    let group = [], complete = [], previousUpdate = -Infinity;
    let last = { fen, depth: 0, lines: [], best: null, engine: ENGINE_BUILD };
    const convert = rows => rows.map(row =>
      ({ ...row, ...annotatePv(fen, row.moves), moves: undefined })).filter(row => row.uci.length);
    const observe = line => {
      const row = parseInfo(line, pov);
      if (!row) return;
      if (row.rank === 1) group = [row];
      else if (group[0]?.depth === row.depth && row.rank === group.length + 1) group.push(row);
      else return;
      if (group.length !== maxPv || row.depth < last.depth) return;
      if (new Set(group.map(candidate => candidate.moves[0])).size !== group.length) return;
      if (options.play) {
        last = { ...last, depth: row.depth, best: group[0].moves[0] };
        return;
      }
      complete = group;
      const now = performance.now();
      if (!onProgress || signal?.aborted || now - previousUpdate < 120) return;
      previousUpdate = now;
      const lines = convert(group);
      last = { ...last, depth: row.depth, lines, best: lines[0]?.uci[0] || null };
      if (!signal?.aborted) onProgress?.(last);
    };
    const time = options.play ? Math.min(options.time, rootMoves.length === 1 ? 180 : 800) : options.time;
    const go = 'go ' + (options.limit === 'depth' ? 'depth ' + options.depth : 'movetime ' + time)
      + (rootMoves.length ? ' searchmoves ' + rootMoves.join(' ') : '');
    const moveText = await this.exchange(
      'position fen ' + input.fen + (input.moves.length ? ' moves ' + input.moves.join(' ') : '') + '\n' + go,
      line => line.startsWith('bestmove '), options.limit === 'depth' ? 60_000 : time + 10_000, { observe, signal },
    );
    const best = moveText.split(' ')[1];
    if (!options.play && complete.length) {
      const lines = convert(complete);
      last = { ...last, depth:complete[0].depth, lines, best:lines[0]?.uci[0] || null };
    }
    if (!options.play && !last.lines.length && group.length) {
      const unique = group.filter((row, i) => group.findIndex(candidate => candidate.moves[0] === row.moves[0]) === i);
      last = { ...last, depth: group[0].depth, lines: convert(unique) };
    }
    return { ...last, best: legal.has(best) ? best : last.best, elapsedMs: Math.round(performance.now() - elapsedStart) };
  }

  close() {
    clearTimeout(this.idle);
    const child = this.process;
    if (!child) return;
    this.current?.fail(CANCELLED());
    this.process = null;
    child.stdin.end('quit\n');
    setTimeout(() => { if (child.exitCode === null) child.kill(); }, 600).unref();
  }
}
