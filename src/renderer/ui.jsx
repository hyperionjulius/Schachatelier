import React, { useEffect, useRef } from 'react';
import { ChevronDown, X } from 'lucide-react';

export const COLOR = { w: 'Weiß', b: 'Schwarz' };
export const LABELS = { train: 'Eröffnung', play: 'Gegen Stockfish', analysis: 'Analyse', puzzle: 'Taktik', blind: 'Blindschach', review: 'Wiederholung' };
export const FILES = 'abcdefgh';
export const PIECE_NAME = { k: 'König', q: 'Dame', r: 'Turm', b: 'Läufer', n: 'Springer', p: 'Bauer' };
export const PIECE_SRC = piece => './pieces/' + piece.color + piece.type.toUpperCase() + '.png';
export const message = error => String(error?.message || error || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function scoreText(score) {
  if (!score) return '—';
  if (score.type === 'mate') return (score.value < 0 ? '−' : '') + 'M' + Math.abs(score.value);
  const number = score.value / 100;
  return (number > 0 ? '+' : '') + number.toFixed(2).replace('-', '−');
}

export function IconButton({ icon: Icon, label, active, onClick, disabled, className = '' }) {
  return <button type="button" className={'icon-button ' + (active ? 'is-active ' : '') + className}
    title={label} aria-label={label} aria-pressed={typeof active === 'boolean' ? active : undefined} onClick={onClick} disabled={disabled}><Icon size={17} strokeWidth={1.8} /></button>;
}

export function SelectField({ label, value, onChange, children }) {
  return <label className="field"><span>{label}</span><div className="select-wrap"><select aria-label={label} value={value}
    onChange={event => onChange(event.target.value)}>{children}</select><ChevronDown size={14} /></div></label>;
}

export function NumberField({ label, value, onChange, min, max, step = 1, unit }) {
  return <label className="field"><span>{label}</span><div className="number-wrap"><input aria-label={label} type="number" value={value}
    min={min} max={max} step={step} onChange={event => {
      if (event.target.value === '') return;
      const number = Number(event.target.value);
      if (Number.isFinite(number)) onChange(Math.max(min, Math.min(max, number)));
    }} />{unit && <span>{unit}</span>}</div></label>;
}

export function Toggle({ label, checked, onChange }) {
  return <label className="toggle"><span>{label}</span><input type="checkbox" checked={Boolean(checked)}
    onChange={event => onChange(event.target.checked)} /><span className="switch" aria-hidden="true" /></label>;
}

export function Modal({ title, children, onClose, wide, label }) {
  const panel = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = panel.current;
    const area = document.querySelectorAll('.app-shell > :is(header,main)');
    area.forEach(el => { el.inert = true; });
    dialog.focus({ preventScroll: true });
    const trap = event => {
      if (event.key !== 'Tab') return;
      const all = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')].filter(el => el.getClientRects().length);
      if (!all.length) return;
      if (event.shiftKey && [dialog, all[0]].includes(document.activeElement)) { event.preventDefault(); all.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === all.at(-1)) { event.preventDefault(); all[0].focus(); }
    };
    dialog.addEventListener('keydown',trap);
    return () => {
      dialog.removeEventListener('keydown',trap);
      area.forEach(el => { el.inert = false; });
      previous?.focus({ preventScroll:true });
    };
  }, []);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section tabIndex={-1} ref={panel} className={'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label={label || title}
      onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <header><h2>{title}</h2><IconButton icon={X} label="Schließen" onClick={onClose} /></header>
      {children}
    </section>
  </div>;
}
