// Schachbrett- und Figuren-Darstellung (Fachlichkeit – getrennt vom Museion-Oberflächenschema).
import { preloadPieces } from './boardCanvas';

export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
  last: string;
  selected: string;
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'brown', name: 'Lichess Braun', light: '#f0d9b5', dark: '#b58863', last: 'rgba(155,199,0,0.41)', selected: 'rgba(20,85,30,0.5)' },
  { id: 'green', name: 'Turnier Grün', light: '#ebecd0', dark: '#739552', last: 'rgba(255,255,51,0.45)', selected: 'rgba(255,255,51,0.5)' },
  { id: 'blue', name: 'Gletscher', light: '#dee3e6', dark: '#8ca2ad', last: 'rgba(155,199,0,0.41)', selected: 'rgba(20,85,30,0.5)' },
  { id: 'night', name: 'Nachtblau', light: '#c9d2dc', dark: '#4b6584', last: 'rgba(120,200,255,0.42)', selected: 'rgba(80,160,255,0.5)' },
  { id: 'wood', name: 'Walnuss', light: '#e8c99b', dark: '#a0703f', last: 'rgba(205,210,106,0.6)', selected: 'rgba(205,210,106,0.75)' },
  { id: 'purple', name: 'Amethyst', light: '#e6dff2', dark: '#8e76b5', last: 'rgba(250,210,90,0.45)', selected: 'rgba(250,210,90,0.55)' },
  { id: 'coral', name: 'Koralle', light: '#f2e3d3', dark: '#d58b6e', last: 'rgba(120,180,120,0.5)', selected: 'rgba(120,180,120,0.6)' },
  { id: 'slate', name: 'Schiefer', light: '#c7c7c7', dark: '#6e6e6e', last: 'rgba(155,199,0,0.41)', selected: 'rgba(20,85,30,0.5)' },
];

export const PIECE_SETS: { id: string; name: string }[] = [
  { id: 'cburnett', name: 'Klassisch' },
  { id: 'merida', name: 'Merida' },
  { id: 'maestro', name: 'Maestro' },
  { id: 'california', name: 'California' },
  { id: 'staunty', name: 'Staunty' },
  { id: 'alpha', name: 'Alpha' },
  { id: 'horsey', name: 'Horsey' },
  { id: 'pixel', name: 'Pixel' },
];

function boardSvg(light: string, dark: string): string {
  let rects = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) rects += `<rect x="${f}" y="${r}" width="1" height="1"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

const ROLES: [string, string][] = [
  ['pawn', 'P'],
  ['knight', 'N'],
  ['bishop', 'B'],
  ['rook', 'R'],
  ['queen', 'Q'],
  ['king', 'K'],
];

export function pieceUrl(set: string, color: 'w' | 'b', role: string): string {
  return `${import.meta.env.BASE_URL}pieces/${set}/${color}${role.toUpperCase()}.svg`;
}

export function applyBoardAppearance(themeId: string, pieceSet: string) {
  void preloadPieces(pieceSet);
  const t = BOARD_THEMES.find((b) => b.id === themeId) ?? BOARD_THEMES[0];
  const root = document.documentElement.style;
  root.setProperty('--board-bg', boardSvg(t.light, t.dark));
  root.setProperty('--board-light', t.light);
  root.setProperty('--board-dark', t.dark);
  root.setProperty('--board-last', t.last);
  root.setProperty('--board-selected', t.selected);

  let style = document.getElementById('piece-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'piece-style';
    document.head.appendChild(style);
  }
  let css = '';
  for (const [role, letter] of ROLES) {
    for (const [color, c] of [['white', 'w'], ['black', 'b']] as const) {
      css += `.cg-wrap piece.${role}.${color}{background-image:url('${pieceUrl(pieceSet, c, letter)}')}\n`;
    }
  }
  style.textContent = css;
}

export function boardPreviewBg(themeId: string): string {
  const t = BOARD_THEMES.find((b) => b.id === themeId) ?? BOARD_THEMES[0];
  return boardSvg(t.light, t.dark);
}
