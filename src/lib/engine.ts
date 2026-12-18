// Schlanker UCI-Wrapper um Stockfish 19 (WASM, single-threaded) im Web Worker.
import { useSyncExternalStore } from 'react';

export type EngineStatus = 'idle' | 'loading' | 'ready' | 'locked';
let engineStatus: EngineStatus = 'idle';
const statusListeners = new Set<() => void>();
function setEngineStatus(next: EngineStatus) {
  if (engineStatus === next) return;
  engineStatus = next;
  for (const listener of statusListeners) listener();
}
export function useEngineStatus(): EngineStatus {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    () => (engineLocked ? 'locked' : engineStatus),
    () => 'idle',
  );
}

export interface EngineLine {
  multipv: number;
  depth: number;
  /** Bewertung aus Sicht von Weiß in Centipawns */
  cp?: number;
  /** Matt in n (positiv: Weiß setzt matt) aus Sicht von Weiß */
  mate?: number;
  pv: string[];
}

export interface SearchResult {
  bestmove: string;
  lines: EngineLine[];
  fen: string;
}

export interface SearchOptions {
  depth?: number;
  movetime?: number;
  nodes?: number;
  infinite?: boolean;
  multipv?: number;
  elo?: number; // UCI_LimitStrength
  skill?: number;
  /** Vor allen wartenden Aufträgen einreihen (für Prüfungen, auf die der Nutzer wartet) */
  priority?: boolean;
  onInfo?: (lines: EngineLine[]) => void;
}

interface Job {
  fen: string;
  opts: SearchOptions;
  resolve: (r: SearchResult) => void;
}

const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`;

export class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private queue: Job[] = [];
  private current: { job: Job; lines: Map<number, EngineLine>; white: boolean; lastEmit: number } | null = null;
  private waiters: { match: (l: string) => boolean; resolve: () => void; reject: (e: Error) => void }[] = [];

  private init(): Promise<void> {
    if (this.ready) return this.ready;
    setEngineStatus('loading');
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e: MessageEvent) => this.onLine(String(e.data));
    // Stürzt der Worker ab (z. B. Speicher auf dem iPhone), dürfen wartende Aufrufe nicht ewig hängen
    this.worker.onerror = () => this.fail();
    this.ready = (async () => {
      this.send('uci');
      await this.waitFor((l) => l === 'uciok');
      this.send('setoption name Hash value 32');
      this.send('isready');
      await this.waitFor((l) => l === 'readyok');
      setEngineStatus('ready');
    })();
    return this.ready;
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  private waitFor(match: (l: string) => boolean): Promise<void> {
    return new Promise((resolve, reject) => this.waiters.push({ match, resolve, reject }));
  }

  /** Worker verwerfen und alle offenen Aufträge leer beenden; der nächste Aufruf startet neu. */
  private fail() {
    const w = this.worker;
    this.worker = null;
    this.ready = null;
    w?.terminate();
    const waiters = this.waiters;
    this.waiters = [];
    for (const x of waiters) x.reject(new Error('engine failed'));
    const jobs = [...(this.current ? [this.current.job] : []), ...this.queue];
    this.current = null;
    this.queue = [];
    for (const j of jobs) j.resolve({ bestmove: '', lines: [], fen: j.fen });
    setEngineStatus('idle');
  }

  private onLine(line: string) {
    for (let i = 0; i < this.waiters.length; i++) {
      if (this.waiters[i].match(line)) {
        const w = this.waiters.splice(i, 1)[0];
        w.resolve();
        i--;
      }
    }
    if (!this.current) return;
    if (line.startsWith('info') && line.includes(' pv ')) this.parseInfo(line);
    else if (line.startsWith('bestmove')) {
      const cur = this.current;
      this.current = null;
      const best = line.split(' ')[1];
      cur.job.resolve({ bestmove: best === '(none)' ? '' : best, lines: this.sorted(cur.lines), fen: cur.job.fen });
      this.next();
    } else if (line.startsWith('info depth 0') && line.includes('score mate 0')) {
      // Stellung ist bereits matt
    }
  }

  private parseInfo(line: string) {
    const cur = this.current!;
    if (line.includes('lowerbound') || line.includes('upperbound')) return;
    const t = line.split(' ');
    const get = (k: string) => {
      const i = t.indexOf(k);
      return i >= 0 ? t[i + 1] : undefined;
    };
    const depth = +(get('depth') ?? 0);
    const multipv = +(get('multipv') ?? 1);
    const scoreIdx = t.indexOf('score');
    if (scoreIdx < 0) return;
    const kind = t[scoreIdx + 1];
    const val = +t[scoreIdx + 2];
    const sign = cur.white ? 1 : -1;
    const pv = t.slice(t.indexOf('pv') + 1);
    const entry: EngineLine = { multipv, depth, pv };
    if (kind === 'cp') entry.cp = val * sign;
    else entry.mate = val * sign;
    cur.lines.set(multipv, entry);
    const now = performance.now();
    if (cur.job.opts.onInfo && (now - cur.lastEmit > 120 || multipv === (cur.job.opts.multipv ?? 1))) {
      cur.lastEmit = now;
      cur.job.opts.onInfo(this.sorted(cur.lines));
    }
  }

  private sorted(m: Map<number, EngineLine>): EngineLine[] {
    return [...m.values()].sort((a, b) => a.multipv - b.multipv);
  }

  private next() {
    if (this.current || !this.queue.length) return;
    const job = this.queue.shift()!;
    const o = job.opts;
    this.current = { job, lines: new Map(), white: job.fen.split(' ')[1] !== 'b', lastEmit: 0 };
    this.send(`setoption name MultiPV value ${o.multipv ?? 1}`);
    if (o.elo) {
      this.send('setoption name UCI_LimitStrength value true');
      this.send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, Math.round(o.elo)))}`);
    } else {
      this.send('setoption name UCI_LimitStrength value false');
    }
    this.send(`setoption name Skill Level value ${o.skill ?? 20}`);
    this.send(`position fen ${job.fen}`);
    if (o.infinite) this.send('go infinite');
    else if (o.nodes) this.send(`go nodes ${o.nodes}`);
    else if (o.depth && o.movetime) this.send(`go depth ${o.depth} movetime ${o.movetime}`);
    else if (o.depth) this.send(`go depth ${o.depth}`);
    else this.send(`go movetime ${o.movetime ?? 1000}`);
  }

  async search(fen: string, opts: SearchOptions = {}): Promise<SearchResult> {
    // Fair-Play-Sperre: während einer Lichess-Partie rechnet die Engine nicht
    if (engineLocked) return { bestmove: '', lines: [], fen };
    try {
      await this.init();
    } catch {
      return { bestmove: '', lines: [], fen };
    }
    return new Promise((resolve) => {
      if (opts.priority) {
        // hinter anderen Prioritätsaufträgen, aber vor Hintergrundaufträgen
        const i = this.queue.findIndex((j) => !j.opts.priority);
        this.queue.splice(i < 0 ? this.queue.length : i, 0, { fen, opts, resolve });
      } else this.queue.push({ fen, opts, resolve });
      this.next();
    });
  }

  /** Bricht laufende Suche ab und verwirft wartende Aufträge. */
  stop() {
    for (const j of this.queue) j.resolve({ bestmove: '', lines: [], fen: j.fen });
    this.queue = [];
    if (this.current) this.send('stop');
  }

  newGame() {
    if (this.worker) this.send('ucinewgame');
  }
}

const engines: Record<string, Engine> = {};
let engineLocked = false;

/** Sperrt (oder entsperrt) alle Engines – laufende Suchen werden sofort abgebrochen. */
export function setEngineLock(locked: boolean) {
  engineLocked = locked;
  if (locked) for (const e of Object.values(engines)) e.stop();
  for (const listener of statusListeners) listener();
}

export function isEngineLocked() {
  return engineLocked;
}
export function getEngine(name: 'analysis' | 'bot' | 'review' = 'analysis'): Engine {
  if (!engines[name]) engines[name] = new Engine();
  return engines[name];
}

// ---------- Bewertungs-Hilfen ----------

export function lineToCp(l: Pick<EngineLine, 'cp' | 'mate'> | undefined): number {
  if (!l) return 0;
  if (l.mate !== undefined) return l.mate > 0 ? 10000 - l.mate * 10 : l.mate < 0 ? -10000 - l.mate * 10 : 0;
  return l.cp ?? 0;
}

/** Gewinnwahrscheinlichkeit für Weiß in Prozent (Lichess-Formel) */
export function winPercent(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function formatEval(l: Pick<EngineLine, 'cp' | 'mate'> | undefined): string {
  if (!l) return '…';
  if (l.mate !== undefined) return l.mate === 0 ? '#' : `${l.mate > 0 ? '' : '-'}M${Math.abs(l.mate)}`;
  const v = (l.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}
