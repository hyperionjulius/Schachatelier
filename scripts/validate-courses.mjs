// Prüft alle Kurslinien auf legale Züge: node scripts/validate-courses.mjs
import { Chess } from 'chess.js';
import { COURSES } from '../src/data/courses.ts';
let errors = 0, lines = 0;
for (const c of COURSES) {
  for (const l of c.lines) {
    lines++;
    const chess = new Chess();
    const re = /\{([^}]*)\}|(\S+)/g; let m; let n = 0;
    while ((m = re.exec(l.pgn))) {
      if (m[1] !== undefined) continue;
      try { chess.move(m[2]); n++; } catch { console.log(`✗ ${c.id}/${l.id}: Zug ${n + 1} "${m[2]}" illegal (FEN ${chess.fen()})`); errors++; break; }
    }
    const last = chess.history().length;
    const userEnds = (last % 2 === 1) === (c.side === 'white');
    if (!userEnds) console.log(`  · ${c.id}/${l.id}: endet mit Gegnerzug (${last} Halbzüge)`);
  }
}
console.log(`${lines} Linien geprüft, ${errors} Fehler`);
