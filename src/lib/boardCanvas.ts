import { BOARD_THEMES, pieceUrl } from './appearance';

/**
 * Zeichnet Vorschau-Bretter auf ein Canvas statt aus vielen einzelnen SVG-Figuren.
 * Safari rendert jede SVG-Figur als eigene Grafik – eine Seite mit 16 Vorschauen (über 500 Figuren)
 * blieb auf dem iPhone beim Tab-Wechsel bis zu einer Sekunde schwarz. Hier wird jede Figur nur einmal
 * gerastert, danach ist ein Brett ein paar Kopien fertiger Bitmaps (< 1 ms) und kann synchron
 * gezeichnet werden, bevor der Browser das nächste Bild zeigt.
 */
const SIZE = 480;
const SQ = SIZE / 8;
const MAX_CACHED = 24;

const ROLES = ['p', 'n', 'b', 'r', 'q', 'k'];
const sprites = new Map<string, HTMLCanvasElement | null>();
const loading = new Map<string, Promise<void>>();
const canvases = new Map<string, HTMLCanvasElement>();

export interface BoardImageOptions {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: string[];
  pieceSet: string;
  theme: string;
}

export function boardImageKey(o: BoardImageOptions) {
  return [o.fen.split(' ')[0], o.orientation, o.lastMove?.join('') ?? '', o.pieceSet, o.theme].join('|');
}

/** Lädt und rastert alle Figuren eines Sets (einmalig, danach sofort verfügbar) */
export function preloadPieces(set: string): Promise<void> {
  let p = loading.get(set);
  if (!p) {
    p = Promise.all(
      ['w', 'b'].flatMap((c) =>
        ROLES.map(
          (r) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                const cv = document.createElement('canvas');
                cv.width = cv.height = SQ;
                cv.getContext('2d')?.drawImage(img, 0, 0, SQ, SQ);
                sprites.set(`${set}/${c}${r}`, cv);
                resolve();
              };
              img.onerror = () => {
                sprites.set(`${set}/${c}${r}`, null);
                resolve();
              };
              img.src = pieceUrl(set, c as 'w' | 'b', r);
            }),
        ),
      ),
    ).then(() => undefined);
    loading.set(set, p);
  }
  return p;
}

const piecesReady = (set: string) => ['w', 'b'].every((c) => ROLES.every((r) => sprites.has(`${set}/${c}${r}`)));

function paint(cv: HTMLCanvasElement, o: BoardImageOptions) {
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  const theme = BOARD_THEMES.find((t) => t.id === o.theme) ?? BOARD_THEMES[0];
  const flip = o.orientation === 'black';
  const x = (file: number) => (flip ? 7 - file : file) * SQ;
  const y = (rank: number) => (flip ? rank : 7 - rank) * SQ;

  ctx.fillStyle = theme.light;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = theme.dark;
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2 === 0) ctx.fillRect(x(f), y(r), SQ, SQ);
  if (o.lastMove) {
    ctx.fillStyle = theme.last;
    for (const s of o.lastMove) ctx.fillRect(x(s.charCodeAt(0) - 97), y(+s[1] - 1), SQ, SQ);
  }
  o.fen
    .split(' ')[0]
    .split('/')
    .forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) {
          f += +ch;
          continue;
        }
        const sprite = sprites.get(`${o.pieceSet}/${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toLowerCase()}`);
        if (sprite) ctx.drawImage(sprite, x(f), y(7 - i));
        f++;
      }
    });
}

/**
 * Liefert ein fertig gezeichnetes Canvas für diese Stellung. Sind die Figuren noch nicht geladen,
 * kommt zuerst nur das Brett und die Figuren werden nachgezeichnet.
 */
export function boardCanvas(o: BoardImageOptions): HTMLCanvasElement {
  const key = boardImageKey(o);
  const hit = canvases.get(key);
  // ein Canvas kann nur an einer Stelle hängen – bei doppelter Stellung ein zweites zeichnen
  if (hit && !hit.isConnected) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  paint(cv, o);
  if (!piecesReady(o.pieceSet)) void preloadPieces(o.pieceSet).then(() => paint(cv, o));
  if (!hit) {
    canvases.set(key, cv);
    if (canvases.size > MAX_CACHED) canvases.delete(canvases.keys().next().value!);
  }
  return cv;
}
