import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Transform } from 'node:stream';
import { Decompress } from 'fzstd';

function zstdDecoder() {
  const decoder = new Decompress(chunk => stream.push(Buffer.from(chunk)));
  const stream = new Transform({
    transform(chunk, encoding, done) {
      try { decoder.push(chunk); done(); }
      catch (error) { done(error); }
    },
    flush(done) {
      try { decoder.push(new Uint8Array(), true); done(); }
      catch (error) { done(error); }
    },
  });
  return stream;
}

function csvFields(line) {
  if (!line.includes('"')) return line.split(',');
  const parts = [];
  let field = '', quoted = false;
  for (let ix = 0; ix < line.length; ix++) {
    const char = line[ix];
    if (char === '"' && quoted && line[ix + 1] === '"') { field += '"'; ix++; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { parts.push(field); field = ''; }
    else field += char;
  }
  return [...parts, field];
}

export async function importPuzzleFile(store, file, onProgress) {
  const raw = createReadStream(file);
  const input = file.toLowerCase().endsWith('.zst') ? raw.pipe(zstdDecoder()) : raw;
  if (input !== raw) raw.on('error', error => input.destroy(error));
  const rl = createInterface({ input, crlfDelay: Infinity });
  let failure;
  rl.on('error', error => { failure = error; });
  input.on('error', error => { failure = error; rl.close(); });
  let rows = [], imported = 0, skipped = 0;
  try {
    for await (const line of rl) {
      const [id, originalFen, moves, rating, , , , themes, link, openings] = csvFields(line);
      if (id === 'PuzzleId' || !line.trim()) continue;
      if (!/^[\w-]{3,30}$/.test(id) || !/\S+ \S+/.test(moves || '') || !originalFen || !rating || !Number.isInteger(Number(rating))) {
        skipped++;
        continue;
      }
      rows.push({ id, originalFen, moves, rating: Number(rating), themes: (themes || '').split(' ').filter(Boolean),
        openings: (openings || '').split(' ').filter(Boolean), link });
      if (rows.length >= 4000) {
        store.putPuzzles(rows);
        imported += rows.length;
        rows = [];
        if (imported % 20000 === 0) onProgress?.({ imported });
        await new Promise(resolve => setImmediate(resolve));
      }
    }
    if (failure) throw failure;
    if (rows.length) store.putPuzzles(rows);
    return { imported: imported + rows.length, skipped };
  } finally {
    rl.close();
    input.destroy();
    raw.destroy();
  }
}
