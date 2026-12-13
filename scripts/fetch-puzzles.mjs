// Lädt einen Ausschnitt der Lichess-Aufgabendatenbank (CC0) und erzeugt
// nach Wertung sortierte JSON-Pakete unter public/puzzles/.
// Aufruf: node scripts/fetch-puzzles.mjs
import https from 'node:https';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const OUT = path.resolve('public/puzzles');
const MAX_LINES = 2_400_000;
const BAND_CAP = 900;
const THEME_FLOOR = 40;

fs.mkdirSync(OUT, { recursive: true });

const bands = new Map(); // band -> puzzles[]
const bandThemes = new Map(); // band -> Map(theme -> count)
let lines = 0;
let buffer = '';
let done = false;

function bandOf(r) {
  return Math.max(400, Math.min(2900, Math.floor(r / 100) * 100));
}

function consider(line) {
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const p = line.split(',');
  if (p.length < 9 || p[0] === 'PuzzleId') return;
  const rating = +p[3], rd = +p[4], pop = +p[5], plays = +p[6];
  if (rd > 95 || pop < 82 || plays < 300) return;
  const themes = p[7].split(' ').filter(Boolean);
  const band = bandOf(rating);
  if (!bands.has(band)) { bands.set(band, []); bandThemes.set(band, new Map()); }
  const list = bands.get(band), tc = bandThemes.get(band);
  const rare = themes.some((t) => (tc.get(t) || 0) < THEME_FLOOR);
  if (list.length >= BAND_CAP && !(rare && list.length < BAND_CAP * 1.4)) return;
  for (const t of themes) tc.set(t, (tc.get(t) || 0) + 1);
  const entry = [p[0], p[1], p[2], rating, themes.join(' ')];
  if (p[9]) entry.push(p[9]);
  list.push(entry);
}

function finish() {
  if (done) return;
  done = true;
  const index = { bands: {}, themes: {}, total: 0 };
  for (const [band, list] of [...bands.entries()].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a[3] - b[3]);
    fs.writeFileSync(path.join(OUT, `r${band}.json`), JSON.stringify(list));
    index.bands[band] = list.length;
    index.total += list.length;
    for (const e of list) for (const t of e[4].split(' ')) index.themes[t] = (index.themes[t] || 0) + 1;
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
  console.log(`\n${lines} Zeilen gelesen, ${index.total} Aufgaben gespeichert.`);
  process.exit(0);
}

https.get(URL, (res) => {
  const z = zlib.createZstdDecompress();
  res.pipe(z);
  z.on('data', (chunk) => {
    if (done) return;
    buffer += chunk.toString('utf8');
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      lines++;
      consider(line);
      if (lines >= MAX_LINES) { res.destroy(); finish(); return; }
    }
    if (lines % 100000 < 300) process.stdout.write(`\r${lines} Zeilen…`);
  });
  z.on('end', finish);
  z.on('error', (e) => { console.error(e); finish(); });
});
