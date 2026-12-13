import { Chess } from 'chess.js';
import { ENDGAMES } from '../src/data/endgames.ts';
for (const e of ENDGAMES) { try { const c = new Chess(e.fen); console.log('✓', e.id, c.turn(), c.inCheck() ? 'CHECK' : '', c.moves().length, 'Züge'); } catch (err) { console.log('✗', e.id, err.message); } }
