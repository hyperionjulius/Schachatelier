import { OPENINGS } from './library.mjs';
import { START_FEN } from '../chess/model.mjs';
export function identifyOpening(sans, origin=START_FEN) {
  if(origin !== START_FEN) return null;
  let result = null, longest=0;
  for(const [id,opening] of Object.entries(OPENINGS)){
    const n={italian:5,spanish:5,ponziani:5,sicilian:2,french:2,queens:3}[id];
    if(!n || n <= longest || sans.length<n) continue;
    if(opening.lines.some(l=>l.moves.split(' ').slice(0,n).every((m,i)=>sans[i]===m))){
      result=id;longest=n;
    }
  }
  return result;
}
export function overview(score) {
  if (!score) return '';
  const player=score.value<0?'Schwarz':'Weiß';
  if(score.type==='mate') return player+' setzt in '+Math.abs(score.value)+' matt';
  const size=Math.abs(score.value);
  if(size<35) return 'Ausgeglichen';
  return size<100 ? 'Leichter Vorteil für '+player : size<300 ? player+' steht besser' : player+' steht klar besser';
}
export function spokenQuestion(text){
  return text.replace(/\b((?:mein|letzte|beste|nächste|diese|gute|welche)[nrmse]?)\s+zog\b/giu,'$1 Zug');
}
export function safeDraft(run) {
  if(!run?.tree?.nodes?.[run.cursor] || !run.tree.nodes[run.tip] ||
    !['play','train','analysis','puzzle','review','blind'].includes(run.mode)) return false;
  if(run.options?.opening && !Object.hasOwn(OPENINGS,run.options.opening)) return false;
  if(run.mode==='puzzle' && !run.puzzle?.solution?.length) return false;
  if(run.mode==='review' && !run.review?.payload) return false;
  if(run.lastFeedback && !run.lastFeedback?.node?.uci) return false;
  return true;
}
