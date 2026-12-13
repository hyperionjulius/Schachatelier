import React, { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { ArrowDownUp, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Eye, EyeOff, Flag, Focus, RotateCcw, ScanLine } from 'lucide-react';
import { SQUARES } from 'chess.js';
import { asUci } from '../chess/model.mjs';
import { COLOR, FILES, IconButton, PIECE_NAME, PIECE_SRC, scoreText } from './ui.jsx';

const VALID = new Set(SQUARES);

function screenPoint(square, flipped) {
  const x = FILES.indexOf(square[0]), y = 8 - Number(square[1]);
  return flipped ? [7.5 - x, 7.5 - y] : [x + 0.5, y + 0.5];
}

export function Grid({ position, pieces, flipped, theme, hidden, selected, impact, targets = [], last = [], check, arrows = [], onSquare, onDragMove, focusable = true }) {
  const files = flipped ? [...FILES].reverse() : [...FILES];
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const drag = useRef('');
  const origin = useRef('');
  const [marks,setMarks] = useState([]);
  const [sketch,setSketch] = useState('');
  useLayoutEffect(() => { setMarks([]); setSketch(''); origin.current = ''; },[position,hidden]);
  const manual = [...marks,sketch].filter(Boolean);
  const vectors = [...new Set([...arrows, ...manual.filter(mark => mark.slice(0,2) !== mark.slice(2))])];
  return <div className={'board-grid theme-' + theme + (hidden ? ' board-hidden' : '')} aria-label="Schachbrett" title={hidden ? undefined : 'Rechts ziehen für Pfeile · Rechtsklick markiert ein Feld · Linksklick löscht Markierungen'}
    onContextMenu={event => event.preventDefault()}
    onPointerDown={event => {
      if (hidden) return;
      if (event.button === 0) { setMarks([]); return; }
      if (event.button !== 2) return;
      event.preventDefault();
      origin.current = event.target.closest('[data-square]')?.dataset.square || '';
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      if (!origin.current) return;
      const to = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-square]')?.dataset.square;
      setSketch(to ? origin.current + to : '');
    }}
    onLostPointerCapture={() => { origin.current = ''; setSketch(''); }}
    onPointerUp={event => {
      if (event.button !== 2 || !origin.current) return;
      const to = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-square]')?.dataset.square;
      const mark = origin.current + (to || '');
      if (to) setMarks(prev => prev.includes(mark) ? prev.filter(m => m !== mark) : [...prev.slice(-15),mark]);
      origin.current = ''; setSketch('');
    }}>
    {ranks.flatMap((rank, row) => files.map((file, column) => {
      const square = file + rank, piece = hidden ? null : pieces[square];
      const dark = (column + row) % 2 !== 0;
      const isTarget = targets.includes(square), isSelected = square === selected;
      const struck = !hidden && impact?.node.uci.slice(2, 4) === square;
      return <button key={square} type="button" data-square={square}
        aria-label={piece ? square + ' ' + COLOR[piece.color] + ' ' + PIECE_NAME[piece.type] : square}
        className={'square ' + (dark ? 'dark' : 'light') + (isSelected ? ' selected' : '')
          + (last.includes(square) && !hidden ? ' last' : '') + (square === check && !hidden ? ' checked' : '')}
        tabIndex={focusable ? 0 : -1}
        onClick={() => onSquare?.(square)}
        onDragOver={event => { if (onDragMove) event.preventDefault(); }}
        onDrop={event => {
          if (!onDragMove) return;
          event.preventDefault();
          const from = drag.current;
          drag.current = '';
          if (VALID.has(from)) onDragMove(from, square);
        }}>
        {column === 0 && <span className="rank" aria-hidden="true">{rank}</span>}
        {row === 7 && <span className="file" aria-hidden="true">{file}</span>}
        {manual.includes(square+square) && <i className="marked-square"/>}
        {struck && <span aria-hidden="true" key={impact.key} className="move-impact" data-kind={impact.kind} />}
        {isTarget && !hidden && <i className={piece ? 'capture-square' : 'target'} />}
        {piece && <img alt="" src={PIECE_SRC(piece)} draggable={Boolean(onDragMove)} onDragStart={event => {
          if (!onDragMove) return;
          drag.current = square;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', square);
        }} />}
      </button>;
    }))}
    {!hidden && vectors.length > 0 && <svg className="arrow-layer" viewBox="0 0 8 8" aria-hidden="true">
      {vectors.map((move, i) => {
        const color = manual.includes(move) ? '#f5aa46' : '#22b898';
        const [x1, y1] = screenPoint(move.slice(0, 2), flipped), [x2, y2] = screenPoint(move.slice(2, 4), flipped);
        const angle = Math.atan2(y2 - y1, x2 - x1), x = x2 - Math.cos(angle) * .17, y = y2 - Math.sin(angle) * .17;
        const xBase = x - Math.cos(angle) * .40, yBase = y - Math.sin(angle) * .40;
        const w = .21, shiftX = Math.cos(angle + Math.PI / 2) * w, shiftY = Math.sin(angle + Math.PI / 2) * w;
        return <g key={move} data-vector={move} opacity={i === 0 ? '.86' : '.77'}>
          <line x1={x1} y1={y1} x2={xBase} y2={yBase} stroke={color} strokeWidth=".15" strokeLinecap="round" />
          <polygon points={[x + ',' + y, (xBase + shiftX) + ',' + (yBase + shiftY), (xBase - shiftX) + ',' + (yBase - shiftY)].join(' ')} fill={color} />
        </g>;
      })}
    </svg>}
  </div>;
}

export function getPieces(chess) {
  return Object.fromEntries(chess.board().flat().filter(Boolean).map(piece => [piece.square, piece]));
}

function Evaluation({ score, flipped }) {
  const value = !score ? .5 : score.type === 'mate' ? (score.value > 0 ? .98 : .02) : .5 + .47 * Math.tanh(score.value / 325);
  return <div className={'eval-bar ' + (flipped ? 'is-flipped' : '')} title={'Stellungsbewertung ' + scoreText(score)}>
    <div className="eval-white" style={{ height: Math.round(value * 100) + '%' }} />
    <span className={value > .50 ? 'score-light' : 'score-dark'}>{scoreText(score)}</span>
  </div>;
}

export function Board({ chess, latestMove, impact, flipped, theme, allowed, hidden, showEval, analysis, arrow, onMove, onFlip,
  onPrev, onNext, onFirst, onLast, onRestart, onReveal, onReconstruct, onClaim, canClaim, nav, overlay }) {
  const [selected, setSelected] = useState('');
  const [promotion, setPromotion] = useState(null);
  const currentFen = chess.fen();
  const previous = useRef(null), frame = useRef(null);
  useLayoutEffect(() => {
    const old = previous.current;
    const turn = chess.turn();
    previous.current = { fen:currentFen, flipped, hidden, turn, latestMove };
    if (!old || old.hidden || hidden || flipped !== old.flipped || !latestMove || old.fen === currentFen ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (old.turn === turn || old.latestMove && latestMove === old.latestMove) return;
    const dest = latestMove.slice(2,4), from = latestMove.slice(0,2);
    const get = sq => frame.current.querySelector('[data-square="' + sq + '"]');
    const target = get(dest), source = get(from);
    const img = target?.querySelector('img');
    if (!img || !source || source.querySelector('img')) return;
    const x = source.offsetLeft - target.offsetLeft, y = source.offsetTop - target.offsetTop;
    const slide = img.animate([{transform:'translate(' + x + 'px,' + y + 'px)'},{transform:'translate(0,0)'}],
      {duration:125,easing:'cubic-bezier(.18,.7,.25,1)'});
    img.style.zIndex = '3';
    slide.onfinish = () => { img.style.zIndex = ''; };
    return () => { slide.cancel(); img.style.zIndex = ''; };
  },[currentFen,flipped,hidden,latestMove]);
  useEffect(() => { setSelected(''); setPromotion(null); }, [currentFen, allowed, hidden]);
  const pieces = getPieces(chess);
  const legal = allowed && !hidden && selected ? chess.moves({ square: selected, verbose: true }) : [];
  const checkedSquare = chess.isCheck() ? Object.keys(pieces).find(sq => pieces[sq].type === 'k' && pieces[sq].color === chess.turn()) : '';

  const play = (from, to) => {
    if (!allowed || hidden || from === to) return false;
    const legal = chess.moves({ square: from, verbose: true }).filter(move => move.to === to);
    if (!legal.length) return false;
    if (legal.some(move => move.promotion)) setPromotion(legal);
    else onMove(asUci(legal[0]));
    setSelected('');
    return true;
  };

  const select = square => {
    if (!allowed || hidden) return;
    if (selected === square) { setSelected(''); return; }
    if (selected && play(selected, square)) return;
    setSelected(pieces[square]?.color === chess.turn() ? square : '');
  };

  return <div className="board-component">
    <div className="board-with-eval">
      {showEval && !hidden && <Evaluation score={analysis?.lines?.[0]?.score} flipped={flipped} />}
      <div ref={frame} className="board-frame">
        <Grid position={currentFen} pieces={pieces} flipped={flipped} theme={theme} hidden={hidden} selected={selected} impact={impact}
          last={latestMove ? [latestMove.slice(0, 2), latestMove.slice(2, 4)] : []}
          check={checkedSquare} targets={legal.map(move => move.to)} arrows={arrow ? [arrow] : []}
          onSquare={select} onDragMove={allowed && !hidden ? play : null} focusable={!hidden} />
        {hidden && onReveal && <div className="blind-overlay"><ScanLine size={35} strokeWidth={1.25} />
          <strong>Brett ausgeblendet</strong><span>Spiele den nächsten Zug aus dem Kopf.</span>
          <div className="inline-buttons"><button className="tool" onClick={onReveal}><Eye size={14} /> Kurz zeigen</button>
            <button className="tool" onClick={onReconstruct}><Focus size={14} /> Rekonstruieren</button></div></div>}
        {promotion && <div className="promotion-overlay" role="dialog" aria-label="Bauernumwandlung">
          <div><strong>Umwandeln in</strong><div className="promotion-pieces">
            {promotion.map(move => <button key={move.promotion} title={PIECE_NAME[move.promotion]} onClick={() => {
              onMove(asUci(move)); setPromotion(null);
            }}><img alt={PIECE_NAME[move.promotion]} src={PIECE_SRC({ color: move.color, type: move.promotion })} /></button>)}
          </div><button className="text-button" onClick={() => setPromotion(null)}>Abbrechen</button></div>
        </div>}
        {overlay}
      </div>
    </div>
    <div className="board-controls">
      <IconButton icon={ArrowDownUp} label="Brett drehen" onClick={onFlip} />
      {onReveal && !hidden && <IconButton icon={EyeOff} label="Brett ausblenden" onClick={onReveal} />}
      {canClaim && <IconButton icon={Flag} label="Remis beanspruchen" onClick={onClaim} />}
      <div className="transport">
        <IconButton icon={ChevronFirst} label="Anfang" disabled={!nav.prev} onClick={onFirst} />
        <IconButton icon={ChevronLeft} label="Ein Zug zurück" disabled={!nav.prev} onClick={onPrev} />
        <IconButton icon={ChevronRight} label="Ein Zug vor" disabled={!nav.next} onClick={onNext} />
        <IconButton icon={ChevronLast} label="Letzter Zug" disabled={!nav.next} onClick={onLast} />
      </div>
      <IconButton icon={RotateCcw} label="Neu starten" onClick={onRestart} />
    </div>
  </div>;
}

export function Reconstruction({ chess, theme, flipped, onResult }) {
  const [placed, setPlaced] = useState({});
  const [choice, setChoice] = useState({ color: 'w', type: 'p' });
  const expected = getPieces(chess);
  const pieces = ['w', 'b'];
  return <div className="reconstruct">
    <p>Wähle eine Figur und setze sie auf das vermutete Feld. Ein zweiter Klick löscht die Figur.</p>
    <div className="piece-picker">
      {pieces.flatMap(color => ['k', 'q', 'r', 'b', 'n', 'p'].map(type => <button key={color + type}
        aria-label={COLOR[color] + ' ' + PIECE_NAME[type]} className={choice.color === color && choice.type === type ? 'is-active' : ''}
        onClick={() => setChoice({ color, type })}><img src={PIECE_SRC({ color, type })} alt="" /></button>))}
    </div>
    <Grid pieces={placed} flipped={flipped} theme={theme} onSquare={sq => setPlaced(previous => {
      const next = { ...previous };
      if (next[sq]?.color === choice.color && next[sq]?.type === choice.type) delete next[sq];
      else next[sq] = choice;
      return next;
    })} />
    <button className="primary" onClick={() => {
      const details = [...new Set([...Object.keys(expected), ...Object.keys(placed)])].filter(sq =>
        expected[sq]?.color !== placed[sq]?.color || expected[sq]?.type !== placed[sq]?.type)
        .map(square => ({ square, expected: expected[square], actual: placed[square] }));
      onResult(details);
    }}>Stellung prüfen</button>
  </div>;
}
