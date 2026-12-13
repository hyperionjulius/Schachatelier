import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowRight, BarChart3, BookOpen, Bookmark, Check, ChevronRight, Clock3, Crosshair, Download, EyeOff, Focus, Gamepad2, Lightbulb, Plus, Puzzle, Settings2, Target, X } from 'lucide-react';
import { addMove, german, inputChess, makeTree, pathTo, positionAt, positionInput, START_FEN, terminal } from '../chess/model.mjs';
import { DEFAULT_SETTINGS, OPENINGS, openingChoices, pickWeighted, plannedModes } from '../training/library.mjs';
import { describeLine, lessonHint, lineOptions, makeDrill, scoredMoves, summarize } from '../training/session.mjs';
import { identifyOpening, safeDraft } from '../training/position.mjs';
import { RoundBar, RecallBar } from './Round.jsx';
import { Board, Reconstruction } from './Board.jsx';
import Tutor from './Tutor.jsx';
import Side from './Side.jsx';
import MoveFeedback from './MoveFeedback.jsx';
import { useTutorVoice } from './useTutorVoice.jsx';
import { moveKind, playMoveRumble, playMoveSound } from './move-effects.mjs';
import GameSetup from './GameSetup.jsx';
import Settings from './Settings.jsx';
import { LibraryView, ProgressView, PuzzleDialog } from './Library.jsx';
import { COLOR, IconButton, LABELS, Modal, PIECE_NAME, message } from './ui.jsx';

const API = window.atelier;
const BOT_MODES = new Set(['train', 'play', 'blind']);
const MODES = [['train', BookOpen], ['play', Gamepad2], ['puzzle', Puzzle], ['blind', EyeOff], ['analysis', Activity]];
const PUZZLE_FILTER = { min: 0, max: 3500, theme: '', opening: '' };
const EMPTY_META = { stats: { breakdown: [], due: 0, puzzleCount: 0, ratings: [] }, games: [], reviews: [], account: null };

function createRun(mode = 'train', options = {}) {
  return { tree: makeTree(options.fen), cursor: 0, tip: 0, mode, started: Date.now(), mistakes: 0, assisted: false, annotations: [], ...options };
}
const gameRun = game => createRun('analysis', { tree: game.tree, tip: game.cursor, gameId: game.id, headers: game.headers, annotations: game.annotations || [] });
const puzzleRun = puzzle => createRun('puzzle', { puzzle, tree: puzzle.tree, tip: puzzle.cursor, cursor: puzzle.cursor,
  puzzleStep: 0, side: positionAt(puzzle.tree, puzzle.cursor).turn() });
const notationOf = value => String(value).trim().replace(/^([DTLS])(?=[a-h1-8x])/, (_, ch) => ({ D:'Q', T:'R', L:'B', S:'N' })[ch])
  .replace(/=([DTLS])/, (_, ch) => '=' + ({ D:'Q', T:'R', L:'B', S:'N' })[ch]);
const timeLabel = seconds => Math.floor(seconds/60) + ':' + String(seconds % 60).padStart(2, '0');

function Player({ color, display, active, isBot, thinking }) {
  return <div className={'player ' + (active ? 'player-active' : '')}>
    <span className={'player-avatar ' + (isBot ? 'robot' : '')}>{isBot ? <Crosshair size={18}/>:<img alt="" src={'./pieces/' + color + 'N.png'} />}</span>
    <div><strong>{display}</strong>{display !== COLOR[color] && <small>{COLOR[color]}</small>}</div><div className="spacer" />
    {active && <span className="turn"><i className="signal ready"/>{thinking ? 'denkt …' : 'am Zug'}</span>}
  </div>;
}

export default function App() {
  const [preferences, setSettings] = useState(DEFAULT_SETTINGS);
  const [run, setRun] = useState(createRun);
  const settings = useMemo(() => ({ ...preferences, ...run.options }), [preferences, run.options]);
  const [setupMode, setSetupMode] = useState('play');
  const [view, setView] = useState(() => new URLSearchParams(window.location.search).has('settings') ? 'settings' : 'desk');
  const [settingsSection, setSettingsSection] = useState('training');
  const previousView = useRef('desk');
  const restored = useRef(null);
  const [recovering,setRecovering] = useState(false);
  const [boot, setBoot] = useState(false);
  const [loadError,setLoadError] = useState('');
  const [tutorConnection, setTutorConnection] = useState({ status: 'loading', sharing: false, hasSol: null });
  const [tutorConnecting, setTutorConnecting] = useState(false);
  const [meta, setMeta] = useState(EMPTY_META);
  const [chat, setChat] = useState([]);
  const tutorDraft = useRef('');
  const [answering, setAnswering] = useState(false);
  const [engineAvailable, setEngineAvailable] = useState(true);
  const [deeper, setDeeper] = useState(null);
  const [hoverLine, setHoverLine] = useState(null);
  const [analysisError,setAnalysisError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [moveFeedback, setMoveFeedback] = useState(null);
  const [impact, setImpact] = useState(null);
  const [tutorPreview, setTutorPreview] = useState(null);
  const [thinking, setThinking] = useState(false);
  const [pending, setPending] = useState(false);
  const [flip, setFlip] = useState(false);
  const [modal, setModal] = useState('');
  const [notice, setNotice] = useState('');
  const [gameBusy, setGameBusy] = useState('');
  const puzzleRequest = useRef(0);
  const [looking,setLooking] = useState(false);
  const [puzzleBusy, setPuzzleBusy] = useState('');
  const [filter, setFilter] = useState(PUZZLE_FILTER);
  const [pasted, setPasted] = useState('');
  const [pasteType, setPasteType] = useState('pgn');
  const [notation, setNotation] = useState('');
  const queue = run.queue || [];
  const [reviewSide, setReviewSide] = useState('w');
  const [reviewing, setReviewing] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const [briefReveal, setBriefReveal] = useState(false);
  const [reconstruction, setReconstruction] = useState(null);
  const [challenge, setChallenge] = useState(null);
  const [fieldAnswer, setFieldAnswer] = useState('');
  const [repertoire, setRepertoire] = useState([]);
  const [savedOpening, setSavedOpening] = useState(false);
  const requestId = useRef(0);
  const revealTimer = useRef(null);
  const noticeTimer = useRef(null);
  const sending = useRef(false);
  const tutorRequest = useRef(0);
  const impactId = useRef(0);

  const toast = value => {
    clearTimeout(noticeTimer.current);
    setNotice(value);
    noticeTimer.current = setTimeout(() => setNotice(''), 5700);
  };
  const errorToast = error => toast(message(error));
  const stats = meta.stats;
  const chess = useMemo(() => positionAt(run.tree, run.cursor), [run.tree, run.cursor]);
  const input = useMemo(() => positionInput(run.tree, run.cursor), [run.tree, run.cursor]);
  const ply = input.moves.length;
  const side = run.side || settings.side;
  const turn = chess.turn();
  const ended = useMemo(() => terminal(chess), [chess]);
  const done = (run.cursor === run.tip && run.done) || ended;
  const blindRound = run.mode === 'blind' || settings.blind && run.mode === 'train';
  const drill = run.mode === 'train' && !!settings.line;
  const visual = run.mode === 'review' && run.review.payload.visual;
  const historySan = useMemo(() => chess.history(), [chess]);
  const book = useMemo(() => run.mode === 'train' ? bookMoves() : [], [run.mode,run.bookTree,chess,settings.line,settings.opening,settings.weights,settings.plies]);
  const expected = run.mode === 'review' ? run.review.payload.best?.[0]
    : run.mode === 'puzzle' ? run.puzzle.solution[run.puzzleStep] : drill ? book[0]?.uci : null;
  const atTip = run.cursor === run.tip;
  const remaining = Math.max(0, Math.ceil((run.started + (run.pausedMs || 0) + settings.minutes * 60000 - clock) / 1000));
  const timedOut = settings.minutes > 0 && !remaining && BOT_MODES.has(run.mode);
  const hidden = (blindRound || visual && !run.study) && !briefReveal && !done && !timedOut;
  const hiddenHints = hidden || blindRound || (drill && ply < settings.plies || ['puzzle','review'].includes(run.mode)) && !done
    || !settings.help && ['play','train'].includes(run.mode);
  const feedbackEnabled = run.mode === 'analysis' || settings.help
    && (run.mode === 'play' || run.mode === 'train' && !settings.blind);
  const lastFeedback = run.started === moveFeedback?.started ? moveFeedback : run.lastFeedback;
  const canTutor = settings.tutor && !hiddenHints && !hidden;
  const atHistory = !atTip && BOT_MODES.has(run.mode);
  const busyMove = useRef(false);
  useEffect(() => { busyMove.current = false; }, [run]);
  function cancelAnswer() {
    if (!sending.current) return;
    const id = tutorRequest.current++;
    setChat(entries=>entries.map((item,index)=>index===entries.length-1 && item.role==='user' ? {...item,cancelled:true}:item));
    sending.current = false;
    setAnswering(false); setTutorPreview(null);
    void API.cancelAsk(id).catch(() => {});
  }
  const voice = useTutorVoice(view === 'desk' && !modal && settings.showTutor && !hiddenHints && !hidden,
    text => send(text, /\b(?:letzte[rmns]?|mein(?:en|em)?)\s+zug\b/iu.test(text), true), cancelAnswer, run.started);
  useEffect(() => { cancelAnswer(); },[run.started, view, hiddenHints]);
  useEffect(() => { if (!settings.tutor) { voice.isActive() && voice.toggle(); cancelAnswer(); } },[settings.tutor]);
  const voiceUsesCloud = settings.voiceProvider === 'tutor' && settings.tutorProvider === 'chatgpt' && tutorConnection.sharing && tutorConnection.hasSol !== false;
  const visibleImpact = impact && run.started === impact.started && run.tree.nodes[impact.cursor] === impact.node
    ? impact : null;
  const trainingComplete = run.mode === 'train' && ply >= settings.plies && atTip;
  const botTurn = BOT_MODES.has(run.mode) && turn !== side && atTip && !done && !timedOut && !trainingComplete;
  const visibleAnalysis = !botTurn && !hiddenHints && analysis?.fen === chess.fen() ? analysis : null;

  useEffect(() => {
    if (!API) return;
    API.bootstrap().then(data => {
      if (!Object.hasOwn(OPENINGS,data.settings.opening)) data.settings.opening=DEFAULT_SETTINGS.opening;
      setSettings(data.settings); setMeta({ stats: data.stats, games: data.games, reviews: data.reviews, account: data.account });
      setChat(Array.isArray(data.chat) ? data.chat.filter(item => item && typeof item.text==='string').map(item =>
        item.session == null ? {...item,session:'archiv'} : item) : []); setRepertoire(data.repertoire || []);
      if (data.draft) {
        try {
          if (new URLSearchParams(location.search).has('recovery') || !safeDraft(data.draft)) throw Error('draft');
          positionAt(data.draft.tree, data.draft.cursor);
          pathTo(data.draft.tree, data.draft.tip);
          restored.current = data.draft;
          setRun(data.draft);
        } catch { setRun(createRun()); setRecovering(true); }
      }
      setBoot(true);
    }).catch(error => setLoadError(message(error)));
    API.tutorStatus().then(setTutorConnection).catch(() => setTutorConnection({ status: 'disconnected', sharing: false }));
    API.status().then(value => setEngineAvailable(value.available)).catch(() => setEngineAvailable(false));
    const a = API.onAnalysis(({ id, result }) => { if (id === requestId.current)
      setAnalysis(old => old?.fen === result.fen && old.depth > result.depth ? old : result); });
    const t = API.onTutorPreview(({ id, hint }) => { if (sending.current && id === tutorRequest.current) setTutorPreview(hint); });
    const g = API.onGameProgress(({ done, total }) => setGameBusy('Analysiere ' + done + ' von ' + total + ' Halbzügen …'));
    const p = API.onPuzzleProgress(({ imported }) => setPuzzleBusy(imported.toLocaleString('de') + ' Aufgaben importiert …'));
    return () => { a(); t(); g(); p(); clearTimeout(noticeTimer.current); clearTimeout(revealTimer.current); };
  }, []);

  useEffect(() => {
    if (!impact) return;
    const clear = setTimeout(() => setImpact(previous => previous === impact ? null : previous), 320);
    return () => clearTimeout(clear);
  }, [impact]);

  // A 0.3 draft contains the moves but no lastFeedback. Reconstruct the
  // visible comparison once, without recording another training attempt.
  useEffect(() => {
    const saved=restored.current;
    if(!boot || !saved) return;
    restored.current=null;
    if(run!==saved || !atTip || !feedbackEnabled || hiddenHints || run.lastFeedback || !ply) return;
    const cursor=turn===side && run.mode!=='analysis' ? run.tree.nodes[run.cursor].parent : run.cursor;
    const node=run.tree.nodes[cursor];
    if(!node?.uci) return;
    const before=positionInput(run.tree,node.parent);
    const card={started:run.started,cursor,node,input:before,pending:true};
    setMoveFeedback(card);
    API.feedback({ input:before,mode:run.mode,played:node.uci }).then(analysis=>{
      setMoveFeedback(current=> current===card ? {...card,analysis,pending:false} : current);
    }).catch(()=>setMoveFeedback(current=>current===card? null:current));
  },[boot]);
  useEffect(() => { if (boot) API.settings(preferences).catch(errorToast); }, [boot, preferences]);
  useEffect(() => { if (boot && !recovering) API.draft(run).catch(errorToast); }, [boot, run, recovering]);
  useEffect(() => {
    if(!boot || stats.puzzleCount!=null || (view!=='library' && modal!=='puzzle'))return;
    let active=true;
    API.catalog().then(n=>{if(active)setMeta(m=>({...m,stats:{...m.stats,puzzleCount:n}}))}).catch(errorToast);
    return ()=>{active=false};
  },[boot,view,modal,stats.puzzleCount]);
  useEffect(() => { if (boot) API.chat(chat.slice(-40)).catch(errorToast); }, [boot, chat]);
  useEffect(() => {
    if (!boot || !['library','progress'].includes(view)) return;
    let active = true;
    const refresh = () => API.reviews().then(data => { if (active) setMeta(previous => ({ ...previous, ...data })); }).catch(errorToast);
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [boot, view]);
  useEffect(() => {
    if (!settings.minutes || view !== 'desk' || !BOT_MODES.has(run.mode)) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [settings.minutes, view, run.started]);

  useEffect(() => {
    if (!boot || view !== 'desk' || hiddenHints || botTurn) {
      requestId.current++;
      setPending(false);
      if (boot) API.cancel().catch(() => {});
      return;
    }
    const id = ++requestId.current;
    const extend = deeper?.input === input;
    if (!extend) setAnalysis(null);
    setAnalysisError(''); setPending(true); setHoverLine(null);
    API.analyze({ mode: run.mode, input, settings: extend
      ? {...settings,limit:'time',engineTime:Math.max(settings.engineTime,3000)} : settings, id }).then(result => {
      if (id !== requestId.current || result.cancelled) return;
      setAnalysis(result);
      const score = result.lines?.[0]?.score;
      if (score) setRun(old => {
        if (old.tree !== run.tree || old.cursor !== run.cursor || old.evaluations?.[run.cursor]?.value === score.value &&
          old.evaluations?.[run.cursor]?.type === score.type) return old;
        return { ...old, evaluations: { ...old.evaluations, [run.cursor]: score } };
      });
    }).catch(error => { if (id === requestId.current) setAnalysisError(message(error)); })
      .finally(() => { if (id === requestId.current) setPending(false); });
    return () => { if (id === requestId.current) requestId.current++; };
  }, [boot, view, hiddenHints, botTurn, run.mode, input, deeper, settings.limit, settings.engineTime, settings.depth, settings.threads, settings.hash, settings.multiPv, settings.wdl]);

  function bookMoves() {
    if (!run.bookTree) return openingChoices(settings.line ? settings.opening : identifyOpening(historySan,run.tree.origin) || settings.opening, chess, settings);
    let cursor = 0;
    for (const move of input.moves) {
      cursor = run.bookTree.nodes.findIndex(node => node.parent === cursor && node.uci === move);
      if (cursor < 0) return [];
    }
    return run.bookTree.nodes.filter(node => node.parent === cursor).map(node => ({ uci: node.uci, weight: 1 }));
  }

  function speak(san) {
    if (!settings.speak || voice.isActive() || !window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(german(san));
    utterance.lang = 'de-DE';
    window.speechSynthesis.speak(utterance);
  }

  useEffect(() => {
    if (!boot || view !== 'desk' || !botTurn) { setThinking(false); return; }
    let live = true;
    setThinking(true);
    const compute = async () => {
      try {
        let options = [];
        if (run.mode === 'train' && (settings.answerMix === 'book' || run.bookTree)) {
          const chosen = pickWeighted(book);
          if (chosen) options = [chosen];
        } else if (run.mode === 'train' && settings.answerMix === 'explorer' && meta.account) {
          const source = await API.explore({ input, source: 'lichess', speed: 'rapid' }).catch(() => null);
          const chosen = pickWeighted((source?.moves || []).map(row => ({ uci: row.uci, weight: row.white + row.draws + row.black })));
          if (chosen) options = [chosen];
        }
        if (!live) return;
        // Repertoire choices are already validated. No extra Stockfish process for a fixed reply.
        const result = options.length === 1 && book.some(x=>x.uci===options[0])
          ? await new Promise(resolve=>setTimeout(()=>resolve({best:options[0]}),210))
          : await API.play({ mode: run.mode, input, settings, restricted: options });
        if (!live || result.cancelled || !result.best) return;
        const move = addMove(run.tree, run.cursor, result.best);
        setRun(current => current.tree !== run.tree || current.cursor !== run.cursor ? current : { ...current, ...move, tip: move.cursor });
        speak(move.tree.nodes[move.cursor].san);
      } catch (error) { if (live) errorToast(error); }
      finally { if (live) setThinking(false); }
    };
    void compute();
    return () => { live = false; API.cancelPlay().catch(() => {}); };
  }, [boot, view, botTurn, run.mode, run.tree, run.cursor, input, settings.elo, settings.threads, settings.hash, settings.engineTime,
    settings.answerMix, settings.weights, settings.opening, settings.plies, settings.speak, meta.account]);

  useEffect(() => { setSavedOpening(false); }, [run.cursor, run.tree, run.mode]);

  useEffect(() => {
    setBriefReveal(false);
    clearTimeout(revealTimer.current);
    setNotation('');
    setNotice('');
    setFlip(!!run.restoredFlip);
    setImpact(null);
    const user = meta.account?.username?.toLowerCase();
    const black = run.headers?.Black?.toLowerCase();
    const white = run.headers?.White?.toLowerCase();
    setReviewSide(user && user === black ? 'b' : user && user === white ? 'w' : side);
  }, [run.started]);

  useEffect(() => {
    if (view === 'desk' && !modal) window.scrollTo(0,0);
    if (looking && (view !== 'desk' || modal && modal !== 'puzzle')) cancelLookup();
  }, [run.started, view, modal]);

  function update(patch) { setSettings(previous => ({ ...previous, ...patch })); }
  function navigate(cursor) {
    setImpact(null);
    setRun(previous => previous.tree.nodes[cursor] ? { ...previous, cursor, showHint: false } : previous);
  }
  const mainline = useMemo(() => pathTo(run.tree, run.tip), [run.tree,run.tip]);
  const lineIndex = mainline.indexOf(run.cursor);
  const prev = run.tree.nodes[run.cursor].parent;
  const next = run.cursor === 0 ? mainline[0] : lineIndex >= 0 ? mainline[lineIndex+1] : run.tree.nodes.findIndex(node => node.parent === run.cursor);
  const canNavigate = !['puzzle','review'].includes(run.mode) || Boolean(run.done);

  useEffect(() => {
    const keyboard = event => {
      if (modal || event.defaultPrevented) return;
      if (event.key === 'Escape' && view === 'desk' && run.returnTo && !/TEXTAREA|INPUT/.test(event.target?.tagName)) { resume(); return; }
      const target = event.target;
      const editing = /SELECT|TEXTAREA/.test(target?.tagName || '') ||
        target?.tagName === 'INPUT' && !['checkbox', 'radio', 'range'].includes(target.type);
      if (editing) return;
      if (view === 'settings' && event.key === 'Escape') {
        setView(previousView.current);
        return;
      }
      if (view !== 'desk' || !canNavigate) return;
      if (event.key === 'Home') { event.preventDefault(); navigate(0); }
      if (event.key === 'End') { event.preventDefault(); navigate(run.tip); }
      if (event.key === 'ArrowLeft' && prev !== null) navigate(prev);
      if (event.key === 'ArrowRight' && next > 0) navigate(next);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [prev, next, view, modal, canNavigate, run.tip, run.returnTo]);

  function record(outcome, payload, kind, topic, id) {
    return API.attempt({ id, kind, topic, outcome, payload, frequency: settings.reviewFrequency })
      .then(result => setMeta(previous => ({ ...previous, stats: result.stats, reviews: result.reviews }))).catch(errorToast);
  }

  function cancelLookup() {
    puzzleRequest.current++;
    setLooking(false);
    void API.cancelPuzzle().catch(errorToast);
  }

  async function loadPuzzle(extra = filter, remainingQueue = []) {
    const id = ++puzzleRequest.current;
    setLooking(true);
    try {
      const rows = stats.breakdown.filter(row => row.kind === 'taktik');
      const attempts = rows.reduce((n, row) => n + row.attempts, 0), correct = rows.reduce((n, row) => n + row.independent, 0);
      const target = settings.elo + (attempts >= 5 ? correct / attempts >= .8 ? 350 : correct / attempts < .45 ? -150 : 100 : 150);
      const filters = { ...extra, exclude: run.puzzle?.id || '' };
      let puzzle = null;
      if (extra.min === 0 && extra.max === 3500 && !extra.theme && !extra.opening) {
        puzzle = await API.puzzle({ ...filters, min: Math.max(0, target - 420), max: Math.min(3500, target + 420) });
      }
      if (id !== puzzleRequest.current) return;
      puzzle ||= await API.puzzle(filters);
      if (id !== puzzleRequest.current) return;
      if (!puzzle) return toast('Für diese Filter ist lokal keine andere Aufgabe verfügbar.');
      setRun({ ...puzzleRun(puzzle), queue: remainingQueue }); setView('desk'); setModal(''); setBriefReveal(false);
    } catch (error) { if (id === puzzleRequest.current) errorToast(error); }
    finally { if (id === puzzleRequest.current) setLooking(false); }
  }

  function start(mode, override) {
    if (looking) cancelLookup();
    if (mode === 'puzzle') { setModal('puzzle'); return; }
    setRun(createRun(mode, { side: override?.side || preferences.side, fen: override?.fen,
      options: override?.options || (override?.opening ? { ...override, blind: false } : undefined) }));
    setView('desk'); setModal('');
    setFlip(false); setBriefReveal(false);
  }

  function openGameSetup(mode = 'play') {
    setSetupMode(mode);
    setModal('new-game');
  }

  function restart() {
    if (run.mode === 'puzzle') {
      setRun({ ...puzzleRun(run.puzzle), assisted: true, queue });
      return;
    }
    if (run.mode === 'review') return review(run.review, false, queue, run.returnTo);
    if (run.bookTree || queue.length) return setRun(createRun(run.mode, { side: run.side, fen: run.tree.origin,
      options: run.options, bookTree: run.bookTree, openingTitle: run.openingTitle, queue }));
    if (run.returnTo) return resume();
    if (run.mode === 'analysis' && run.gameId) return navigate(0);
    return start(run.mode, { side: run.side, fen: run.tree.origin, options:
      run.mode==='train' && family!==settings.opening ? {...run.options,opening:family,weights:{}} : run.options });
  }

  function focusPane(pane) {
    update({ workspaceFocus: preferences.workspaceFocus === pane ? 'balanced' : pane });
  }

  function branch() {
    const path = pathTo(run.tree,run.cursor);
    const tree = { origin:run.tree.origin, nodes:[run.tree.nodes[0],
      ...path.map((id,index) => ({ ...run.tree.nodes[id], parent:index }))] };
    setRun(createRun(run.mode,{ tree, cursor:path.length, tip:path.length, side, options:run.options,
      bookTree:run.bookTree, openingTitle:run.openingTitle,
      returnTo:{ parent:{ ...run, cursor:run.tip }, pausedAt:Date.now(), flip } }));
  }

  function resume() {
    if (!run.returnTo) return;
    const { parent, pausedAt } = run.returnTo;
    setRun({ ...parent, pausedMs: (parent.pausedMs || 0) + Math.max(0,Date.now()-pausedAt), restoredFlip: run.returnTo.flip });
    setFlip(run.returnTo.flip);
    setModal('');
  }

  function temporary(next) {
    return { ...next, returnTo: run.returnTo || { parent: run, pausedAt: Date.now(), flip } };
  }

  function review(card, back = false, remainingQueue = [], returnTo = undefined) {
    try {
      if (!card) return;
      if (card.payload.puzzle) setRun({ ...puzzleRun(card.payload.puzzle), queue: remainingQueue });
      else {
        const position = inputChess(card.payload.input);
        const nextRun = createRun('review', { fen: position.fen(), side: position.turn(), review: card,
          queue: remainingQueue, returnTo, study: !!card.payload.visual });
        setRun(back ? temporary(nextRun) : nextRun);
      }
      setView('desk'); setModal(''); setBriefReveal(false);
    } catch (error) { errorToast(error); }
  }

  async function mixed() {
    const due = meta.reviews.find(card => card.due <= Date.now() && (card.payload.input || card.payload.puzzle));
    const plan = plannedModes(preferences, Math.max(3, Math.min(10, Math.round(preferences.minutes / 3) || 5)));
    if (due) review(due, false, plan);
    else { setRun(createRun('train', { side: preferences.side, queue: plan })); setView('desk'); }
  }

  async function nextStep() {
    const [mode, ...rest] = queue;
    if (mode && typeof mode === 'object') review(mode,false,rest);
    else if (mode === 'puzzle') await loadPuzzle(PUZZLE_FILTER, rest);
    else if (mode) setRun(createRun(mode, { side: preferences.side, queue: rest }));
  }

  function confirmMove(node, cursor) {
    busyMove.current = true;
    const kind = moveKind(node.san);
    setImpact({ key: ++impactId.current, started: run.started, cursor, node, kind });
    playMoveSound(kind, settings.moveVolume);
    if (settings.moveHaptics) playMoveRumble(kind);
  }

  function doMove(move) {
    if (busyMove.current || done || timedOut || botTurn || trainingComplete || atHistory || visual ||
      (run.mode === 'puzzle' || run.mode === 'review') && !atTip) return;
    try {
      const result = addMove(run.tree, run.cursor, typeof move === 'string' ? notationOf(move) : move);
      const node = result.tree.nodes[result.cursor], uci = node.uci;
      setNotice('');
      if (run.mode === 'puzzle') {
        const expect = run.puzzle.solution[run.puzzleStep];
        const playerMate = positionAt(result.tree, result.cursor).isCheckmate();
        if (uci !== expect && !playerMate) {
          setRun(current => ({ ...current, mistakes: current.mistakes + 1 }));
          if (!run.mistakes) record('miss', { puzzle: run.puzzle, rating:run.puzzle.rating }, 'taktik',run.puzzle.themes[0] || 'Taktik','puzzle:' + run.puzzle.id);
          return toast('Der Zug löst die Aufgabe noch nicht. Suche nach einer zwingenden Antwort.');
        }
        confirmMove(node, result.cursor);
        let following = result;
        if (!playerMate && run.puzzle.solution[run.puzzleStep + 1]) following = addMove(result.tree, result.cursor, run.puzzle.solution[run.puzzleStep + 1]);
        const step = playerMate ? run.puzzle.solution.length : run.puzzleStep + 2;
        const complete = step >= run.puzzle.solution.length;
        setRun({ ...run, ...following, tip: following.cursor, puzzleStep: step, showHint:false, done: complete ? { text: 'Aufgabe gelöst', winner: side } : null });
        if (complete) record(run.assisted || run.mistakes ? 'assisted' : 'independent',
          { puzzle: run.puzzle, rating: run.puzzle.rating }, 'taktik', run.puzzle.themes[0] || 'Taktik', 'puzzle:' + run.puzzle.id);
        else toast('Richtig. Finde die nächste Fortsetzung.');
        return;
      }
      if (run.mode === 'review') {
        const card = run.review;
        if (!card.payload.best.includes(uci)) {
          setRun(current => ({ ...current, mistakes: current.mistakes + 1 }));
          record('miss', card.payload, card.payload.kind, card.payload.topic, card.id);
          return toast('Versuche einen anderen Plan in dieser Stellung.');
        }
        confirmMove(node, result.cursor);
        setRun({ ...run, ...result, tip: result.cursor, done: { text: 'Wiederholung gelöst', winner: side } });
        record(run.assisted || run.mistakes ? 'assisted' : 'independent', card.payload, card.payload.kind, card.payload.topic, card.id);
        return;
      }
      if (run.mode === 'train') {
        const recognized = !drill && !run.bookTree && identifyOpening([...chess.history(),node.san], run.tree.origin);
        const known = recognized && recognized!==settings.opening ? openingChoices(recognized,chess,settings) : book;
        const topic = run.openingTitle || settings.line || OPENINGS[recognized || settings.opening].name;
        const key = (settings.line || run.openingTitle || recognized || settings.opening) + ':' + chess.fen();
        if (known.length) {
          const outcome = known.some(choice => choice.uci === uci) ? (run.assisted ? 'assisted' : 'independent') : 'miss';
          record(outcome, { input, best: known.map(entry => entry.uci) }, 'abruf', topic, 'abruf:' + key);
          if (drill && outcome === 'miss') {
            setRun(prev => ({ ...prev, mistakes: prev.mistakes + 1, assisted: true }));
            return toast('Legal, aber die gewählte Variante geht anders weiter. Versuche es noch einmal.');
          }
          if (outcome === 'miss' && settings.tutor && !hiddenHints && !recognized) setChat(previous => [...previous, {
            role: 'assistant', session: run.started, source: 'Repertoire',
            text: 'Mit ' + german(node.san) + ' verlässt du die gespeicherten Varianten. Welche Idee hattest du mit dem Zug?',
          }].slice(-40));
        } else if (!hiddenHints && visibleAnalysis?.lines?.[0]?.uci[0] === uci) {
          record(run.assisted ? 'assisted' : 'independent', { input, best: [visibleAnalysis.lines[0].uci[0]] },
            'transfer', topic, 'transfer:' + settings.opening + ':' + chess.fen());
        }
      }
      confirmMove(node, result.cursor);
      setRun({ ...run, ...result, tip: result.cursor, assisted: false, showHint: false,
        successful: (run.successful || 0) + Number(!run.assisted) });
      speak(node.san);
      if (feedbackEnabled) {
        const review = { started: run.started, cursor: result.cursor, node, input, pending: true };
        setMoveFeedback(review);
        const finish = analysis => {
          const measured = { ...review, pending: false, analysis };
          setMoveFeedback(current => current === review ? measured : current);
          if (!analysis) return;
          setRun(current => {
            if (current.started !== run.started || current.tree.nodes[result.cursor] !== node) return current;
            const score = { loss: analysis.loss, uci, score: analysis.score, before: analysis.before, best: analysis.bestUci[0] };
            return { ...current, lastFeedback:measured, evaluations: { ...current.evaluations, [node.parent]: analysis.before, [result.cursor]:analysis.score }, scores: { ...current.scores, [result.cursor]: score } };
          });
          if (analysis.loss >= 90 && ['train','play'].includes(run.mode) && !drill) {
            const card = makeDrill(measured, title);
            if (card) record('miss', card.payload, card.payload.kind, card.payload.topic, card.id);
          }
        };
        void API.feedback({ input, mode: run.mode, played: uci }).then(finish, () => finish(null));
      }
    } catch (error) { toast(message(error).includes('Invalid move') ? 'Dieser Zug ist in der Stellung nicht legal.' : message(error)); }
  }
  async function send(text, compareMove, spoken = false) {
    if (sending.current || (!canTutor && !spoken)) return;
    sending.current = true;
    const id = ++tutorRequest.current;
    const before = chat.filter(item => item.session === run.started && !item.cancelled && !item.retry);
    if (run.mode === 'train' && !trainingComplete) setRun(old => ({ ...old, assisted:true }));
    const answerSettings = spoken ? { ...settings, tutorDetail: 'brief',
      tutorProvider: settings.voiceProvider === 'stockfish' ? 'stockfish' : settings.tutorProvider } : settings;
    setTutorPreview(null);
    const marker = ply ? (turn === 'w' ? 'Nach …' : 'Nach ') + german(run.tree.nodes[run.cursor].san) : 'Startstellung';
    setChat(current => [...current, { role: 'user', text, marker, spoken, session: run.started }].slice(-40));
    setAnswering(true);
    try {
      const provider = answerSettings.tutorProvider === 'chatgpt' && tutorConnection.sharing ? 'chatgpt' : 'stockfish';
      const result = await API.ask({ id, text, input, mode: run.mode, settings: { ...answerSettings, tutorProvider:provider }, history: before, compareMove, userSide: side });
      if (id !== tutorRequest.current) return;
      setChat(current => [...current, { ...result, role: 'assistant', marker, input, session: run.started }].slice(-40));
      if (answerSettings.tutorProvider === 'chatgpt') API.tutorStatus().then(setTutorConnection).catch(() => {});
      return result;
    } catch (error) {
      if (id === tutorRequest.current) {
        setChat(current => [...current,{role:'assistant', session:run.started, text:'Die Antwort konnte nicht geladen werden. Versuche es bitte erneut.', notice:message(error), retry:text}].slice(-40));
      }
    } finally { if(id === tutorRequest.current){ setTutorPreview(null); setAnswering(false); sending.current = false; } }
  }

  async function connectTutor() {
    setNotice('');
    setTutorConnecting(true);
    try {
      setTutorConnection(await API.tutorConnect());
    } catch (error) {
      if (!/cancel/i.test(message(error))) errorToast(error);
      setTutorConnection(await API.tutorStatus().catch(() => ({ status: 'disconnected', sharing: false })));
    } finally {
      setTutorConnecting(false);
    }
  }

  async function disconnectTutor() {
    try { setTutorConnection(await API.tutorDisconnect()); }
    catch (error) {
      errorToast(error);
      setTutorConnection(await API.tutorStatus().catch(() => ({ status: 'disconnected', sharing: false })));
    }
  }

  function pv(moves, startInput = input) {
    if (!moves?.length) return;
    try {
      let state = startInput === input ? { tree: run.tree, cursor: run.cursor }
        : { tree: makeTree(inputChess(startInput).fen()), cursor: 0 };
      for (const move of moves.slice(0, 10)) state = addMove(state.tree, state.cursor, move);
      // Keep the live session intact while following an engine or tutor line.
      const next = createRun('analysis', { ...state, tip: state.cursor, side, previewStart: startInput === input ? run.cursor : 0 });
      setRun(temporary(next));
      setView('desk');
    } catch (error) { errorToast(error); }
  }

  async function loadGame(id) {
    try { setRun(gameRun(await API.loadGame(id))); setView('desk'); setFlip(false); }
    catch (error) { errorToast(error); }
  }

  async function loadOpening(id) {
    try {
      const game = await API.loadGame(id);
      const openingTitle = repertoire.find(row => row.id === id)?.name || 'Eigenes Repertoire';
      setRun(createRun('train', { fen: game.tree.origin, side: settings.side, bookTree: game.tree, openingTitle }));
      setView('desk');
    } catch (error) { errorToast(error); }
  }

  async function importGame(text) {
    try {
      const result = await API.importGame(text ? { text } : undefined);
      setMeta(previous => ({ ...previous, games: result.games }));
      if (result.first) {
        setRun(gameRun(result.first)); setView('desk'); setModal('');
        toast(result.imported + (result.imported === 1 ? ' Partie importiert.' : ' Partien importiert.'));
      }
    } catch (error) { errorToast(error); }
  }

  async function saveOpening() {
    if (!ply) return toast('Spiele zuerst eine Variante, die du speichern möchtest.');
    try {
      const result = await API.saveGame({ tree: run.tree, cursor: run.tip,
        headers: { Event: OPENINGS[actualOpening || family].name, White: 'Weiß', Black: 'Schwarz' } });
      setMeta(previous => ({ ...previous, games: result.games }));
      const row = { id: result.id, name: OPENINGS[actualOpening || family].name + ' · ' + pathTo(run.tree, run.tip).map(id => german(run.tree.nodes[id].san)).slice(-4).join(' ') };
      const next = [...repertoire.filter(item => item.id !== result.id), row];
      await API.repertoire(next);
      setRepertoire(next); setSavedOpening(true); toast('Variante gespeichert · Bibliothek → Eigenes Repertoire');
    } catch (error) { errorToast(error); }
  }

  async function gameReview(full) {
    if (!run.gameId || gameBusy) return;
    setGameBusy('Partieanalyse wird gestartet …');
    try {
      const id = run.gameId;
      setReviewing(true);
      const result = await API.reviewGame({ id, color: reviewSide, full });
      setRun(current => current.gameId === id ? { ...current, annotations: result.annotations } : current);
      const data = await API.reviews();
      setMeta(previous => ({ ...previous, ...data }));
      toast(result.complete ? 'Partieanalyse abgeschlossen.' : 'Die Eröffnungsanalyse ist bereit.');
    } catch (error) { errorToast(error); }
    finally { setReviewing(false); setGameBusy(''); }
  }

  async function puzzleImport() {
    setPuzzleBusy('Warte auf Dateiauswahl …');
    try {
      const result = await API.importPuzzles();
      if (!result.canceled) {
        const data = await API.reviews();
        setMeta(previous => ({ ...previous, ...data }));
        toast(result.imported.toLocaleString('de') + ' Aufgaben importiert.');
      }
    } catch (error) { errorToast(error); }
    finally { setPuzzleBusy(''); }
  }

  async function synchronize() {
    setGameBusy('Rufe abgeschlossene Partien ab …');
    try {
      const result = await API.sync({ count: 250 });
      const { stats } = await API.reviews();
      setMeta(previous => ({ ...previous, stats, games: result.games }));
      toast(result.imported + ' Partien synchronisiert.' + (result.ratingError ? ' ' + result.ratingError : ''));
    } catch (error) { errorToast(error); }
    finally { setGameBusy(''); }
  }

  function reveal() {
    if (briefReveal) { clearTimeout(revealTimer.current); setBriefReveal(false); return; }
    setRun(current => ({ ...current, assisted: true }));
    setBriefReveal(true);
    revealTimer.current = setTimeout(() => setBriefReveal(false), 3500);
  }

  function beginRecall() {
    setRun(current => ({ ...current, study: false }));
    if (visual.full) { setReconstruction(null); setModal('reconstruct'); }
    else {
      setChallenge({ ...visual, name: COLOR[visual.color] + ' · ' + PIECE_NAME[visual.piece] });
      setFieldAnswer(''); setModal('blind-question');
    }
  }

  function recordVisual(success, data, kind, topic, id) {
    const status = !success ? 'miss' : run.assisted || run.mistakes ? 'assisted' : 'independent';
    record(status, { ...data, plies: ply, input, visual: kind }, 'visualisierung', topic, run.review?.id || id);
    if (visual) setRun(current => ({ ...current, mistakes: current.mistakes + Number(!success),
      done: success ? { text: 'Wiederholung gelöst' } : null, study: !success }));
    else if (!success) setRun(current => ({ ...current, mistakes: current.mistakes + 1 }));
  }

  function askFields() {
    const pieces = chess.board().flat().filter(piece => piece && piece.type !== 'p');
    const chosen = pieces[(ply + (run.mistakes || 0)) % pieces.length];
    if (!chosen) return;
    setChallenge({ name: COLOR[chosen.color] + ' · ' + PIECE_NAME[chosen.type], color: chosen.color, piece: chosen.type });
    setFieldAnswer(''); setModal('blind-question');
  }

  function checkFields(event) {
    event.preventDefault();
    const correct = chess.board().flat().filter(piece => piece && piece.color === challenge.color && piece.type === challenge.piece).map(piece => piece.square).sort();
    const answer = [...new Set(fieldAnswer.trim().toLowerCase().split(/[\s,]+/))].sort();
    const success = answer.join() === correct.join();
    recordVisual(success, { expected: correct, answer }, { color: challenge.color, piece: challenge.piece },
      challenge.name, 'blind:' + challenge.color + challenge.piece + ':' + chess.fen());
    setModal(''); setChallenge(null);
    toast(success ? 'Richtig · ' + correct.join(', ') : 'Gesucht war: ' + correct.join(', ') + '.');
  }

  const archived = useRef('');
  useEffect(() => {
    if (!boot || run.mode !== 'play' || run.gameId || !atTip || !done || !ply || archived.current === String(run.started)) return;
    archived.current = String(run.started);
    const me = side === 'w';
    const headers = { White: me ? 'Du' : 'Stockfish', Black: me ? 'Stockfish' : 'Du',
      Event: 'Freie Partie', Result: done.winner === 'w' ? '1-0' : done.winner === 'b' ? '0-1' : '1/2-1/2',
      Date: new Date(run.started).toISOString().slice(0,10).replaceAll('-','.') };
    API.saveGame({ tree: run.tree, cursor: run.tip, headers }).then(({games,id}) => {
      setMeta(old => ({ ...old, games }));
      setRun(old => old.started === run.started ? { ...old, gameId:id, headers } : old);
    }).catch(errorToast);
  }, [boot, run.started, run.mode, atTip, done?.text, ply]);

  if (!API) return <main className="page"><h1>Schachatelier</h1><p>Öffne die native Desktop-App, um auf Stockfish und deine Daten zuzugreifen.</p></main>;
  if (loadError) return <div className="boot"><h1>Training konnte nicht geladen werden</h1><p role="alert">{loadError}</p>
    <button className="primary" onClick={() => location.reload()}>Erneut versuchen</button></div>;
  if (!boot) return <div className="boot"><img src="./pieces/wN.png" alt="" /><h1>Schachatelier</h1><p>Lokales Training wird geladen …</p></div>;

  const defaultFlip = (BOT_MODES.has(run.mode) || ['puzzle','review'].includes(run.mode)) && side === 'b';
  const flipped = flip ? !defaultFlip : defaultFlip;
  const actualOpening = identifyOpening(historySan,run.tree.origin);
  const family = run.mode==='train' && !run.bookTree && !drill && actualOpening || settings.opening;
  const title = run.mode === 'train' ? run.openingTitle || OPENINGS[family].name : run.mode === 'analysis' && run.headers?.White
    ? run.headers.White + ' – ' + run.headers.Black : LABELS[run.mode];
  const upper = flipped ? 'w' : 'b', lower = flipped ? 'b' : 'w';
  const history = run.mode === 'train' ? historySan : [];
  const lineName = run.mode === 'train' && !run.bookTree ? settings.line || describeLine(family, history) : '';
  const rows = scoredMoves(run.tree,run.scores,mainline);
  const summary = summarize(rows);
  const lesson = !botTurn && !atHistory && !trainingComplete && !blindRound && !drill && run.mode === 'train' && !run.bookTree && book.length && settings.help
    ? lessonHint[family]?.[ply] : null;
  const feedbackCard = feedbackEnabled && lastFeedback
    && run.tree.nodes[lastFeedback.cursor]?.uci === lastFeedback.node.uci
    && pathTo(run.tree, run.cursor).includes(lastFeedback.cursor)
    ? <MoveFeedback askWhy={canTutor && view==='desk' && settings.showTutor && !answering && !voice.isActive() && atTip
        ? () => { void send('Warum war mein letzter Zug '+german(lastFeedback.node.san)+' schwächer? Vergleiche die direkte Antwort mit der Alternative.',true); } : null} limited={drill && hiddenHints} review={lastFeedback} notation={settings.notation}
        onTrain={() => review(makeDrill(lastFeedback, title), true)}
        onLine={moves => pv(moves, lastFeedback.input)} /> : null;
  const interactive = !atHistory && !visual && !botTurn && !thinking && !done && !timedOut && !trainingComplete;
  const card = run.puzzle;
  const statusText = done ? done.text : timedOut ? 'Trainingszeit abgelaufen' : trainingComplete ? 'Eröffnung abgeschlossen'
    : atHistory ? 'Frühere Stellung' : visual ? 'Präge dir die Stellung ein.' : drill ? 'Spiele die Variante aus dem Gedächtnis.'
    : run.mode === 'puzzle' ? 'Finde die beste Fortsetzung.' : botTurn ? 'Stockfish berechnet einen Zug.'
    : run.mode === 'train' ? 'Spiele deinen nächsten Eröffnungszug.' : run.mode === 'review' ? 'Welche Fortsetzung funktioniert hier?' : COLOR[turn] + ' ist am Zug.';
  const completed = trainingComplete && <RecallBar run={run} summary={summary} restart={restart} play={() => setRun({ ...run, mode:'play', done:null })} />;
  const bindModal = name => () => { setModal(name); setNotice(''); };
  const dismiss = () => {
    if (looking) cancelLookup();
    if (visual && !done) setRun(current => ({ ...current, study: true }));
    setModal('');
  };
  const openSettings = (section = 'training') => {
    if (view !== 'settings') previousView.current = view;
    setSettingsSection(section);
    setModal('');
    setView('settings');
  };
  const returnFromSettings = () => setView(previousView.current);
  const backLabel = previousView.current === 'library' ? 'Zur Bibliothek'
    : previousView.current === 'progress' ? 'Zum Fortschritt' : 'Zum Brett';
  const player = color => <Player color={color} active={turn === color && !done && !timedOut && !trainingComplete && !atHistory && !visual}
    display={run.mode === 'analysis' ? run.headers?.[color === 'w' ? 'White' : 'Black'] || COLOR[color] : color === side ? 'Du' :
      BOT_MODES.has(run.mode) ? 'Stockfish' : 'Aufgabe'}
    isBot={BOT_MODES.has(run.mode) && color !== side} thinking={botTurn && turn === color} />;

  return <div className="app-shell">
    <header className="appbar">
      <button className="brand" onClick={() => setView('desk')} aria-label="Schachatelier Brett">
        <span className="brand-icon"><img alt="" src="./pieces/wN.png" /></span><span>Schachatelier</span><small className="version">0.5.1</small>
      </button>
      <nav className="main-tabs" aria-label="Navigation">
        {[['desk', Target, 'Trainieren'], ['library', BookOpen, 'Bibliothek'], ['progress', BarChart3, 'Fortschritt']].map(([id, Icon, text]) =>
          <button key={id} onClick={() => setView(id)} className={view === id ? 'is-active' : ''}><Icon size={16}/> <span>{text}</span></button>)}
      </nav>
      <div className="appbar-actions"><span className="status-tag"><i className={'signal ' + (engineAvailable ? 'ready' : '')}/>
        {engineAvailable ? 'Stockfish 19' : 'Engine fehlt'}</span>{view === 'desk' && <button type="button" className="primary" onClick={() => openGameSetup()}><Plus size={16}/> Neue Partie</button>}<IconButton icon={Settings2} label="Einstellungen" active={view === 'settings'}
        onClick={() => view === 'settings' ? returnFromSettings() : openSettings()} /></div>
    </header>

    {recovering && <div className="safe-mode" role="alert">Die gespeicherte Runde konnte nicht geladen werden. Sie bleibt erhalten. Diese Übung wird vorerst nicht gespeichert.
      <button className="tool" onClick={()=>setRecovering(false)}>Aktuelle Runde stattdessen speichern</button></div>}
    {(view === 'desk' || view === 'settings' && previousView.current === 'desk') &&
      <main hidden={view === 'settings'} data-focus={settings.workspaceFocus} className={'desk' + (!settings.showTutor ? ' without-tutor' : '') + (!settings.showMoves ? ' without-side' : '')}>
      {settings.showTutor && <Tutor setVoiceProvider={voiceProvider=>update({voiceProvider})} cancel={cancelAnswer} marker={ply ? (turn === 'w' ? 'Nach …' : 'Nach ') + german(run.tree.nodes[run.cursor].san) : 'Startstellung'} lesson={lesson} hiddenHints={hiddenHints} enabledSetting={settings.tutor}
        hasMove={ply > 0} session={run.started} clear={() => setChat(entries => entries.map(item => item.session === run.started ? {...item,session:'archiv-'+run.started} : item))} voice={voice} voiceUsesCloud={voiceUsesCloud} preview={tutorPreview} focused={settings.workspaceFocus === 'chat'} onFocus={() => focusPane('chat')} chat={chat} draft={tutorDraft} loading={answering} provider={settings.tutorProvider} connection={tutorConnection}
        connecting={tutorConnecting} connect={connectTutor} cancelConnect={() => API.tutorCancelConnect().catch(errorToast)}
        enabled={canTutor} onToggle={() => update({ tutor: !settings.tutor })}
        onLine={(from, moves) => { if (!hiddenHints) pv(moves, from); }}
        send={(text, compare) => {
          if (!canTutor || sending.current || voice.isActive()) return false;
          void send(text, compare); return true;
        }} />}
      <section className="workbench" aria-label="Trainingsbrett" data-blind={!!blindRound}>
        <div className="bench-header"><div>
          <h1 title={title}>{title}</h1><p>{run.mode === 'train' ? run.bookTree ? 'Eigenes Repertoire' : lineName || (settings.help && !blindRound ? OPENINGS[family].notation : 'Aus dem Gedächtnis') : card ? card.rating + ' Rating' : BOT_MODES.has(run.mode) ? settings.elo + ' Elo · ' + COLOR[side] : run.headers?.Opening || ''}</p></div>
          <div className="bench-actions">
            
            <IconButton icon={Settings2} label="Session konfigurieren" onClick={() => openSettings('training')} />
          </div></div>
        <div className="mode-tabs" aria-label="Trainingsmodus">
          {MODES.map(([mode, Icon]) => <button key={mode} className={mode === run.mode ? 'is-active' : ''} aria-pressed={mode === run.mode} aria-label={mode === 'play' ? LABELS[mode] : undefined} title={LABELS[mode]} onClick={() => start(mode)}>
            <Icon size={15}/><span>{mode === 'play' ? 'Freies Spiel' : LABELS[mode]}</span></button>)}
        </div>
        {run.returnTo && <div className="return-line"><span>{run.mode === 'review' ? 'Fehlertraining' : run.mode === 'analysis' ? 'Variante am Brett' : 'Neue Fortsetzung'}</span>
          {run.previewStart != null && <button className="text-button" onClick={() => navigate(run.previewStart)}>Ausgangsstellung</button>}
          <button className="tool" onClick={resume}>Zurück zur Partie</button></div>}
        {!settings.showMoves && feedbackCard}
        <div className="board-stack">
          {player(upper)}
          <Board chess={chess} latestMove={run.tree.nodes[run.cursor].uci} flipped={flipped} theme={settings.boardTheme}
            impact={visibleImpact} allowed={interactive} hidden={hidden} showEval={settings.showEval && !hiddenHints} analysis={visibleAnalysis} onMove={doMove}
            arrow={!hiddenHints && hoverLine?.input === input ? hoverLine.move : run.showHint && expected && !done ? expected :
              !hiddenHints && settings.showArrows && (run.showHint || run.mode === 'analysis') ? visibleAnalysis?.best : null}
            onFlip={() => setFlip(value => !value)} onFirst={() => navigate(0)} onLast={() => navigate(run.tip)}
            onPrev={() => navigate(prev)} onNext={() => navigate(next)} nav={{ prev: canNavigate && prev !== null, next: canNavigate && next > 0 }}
            onRestart={restart}
            onReveal={run.mode === 'blind' || settings.blind && run.mode === 'train' ? reveal : null}
            onReconstruct={() => { setReconstruction(null); setModal('reconstruct'); }}
            canClaim={BOT_MODES.has(run.mode) && side === turn && atTip && !done && (chess.isThreefoldRepetition() || Number(chess.fen().split(' ')[4]) >= 100)}
            onClaim={() => setRun({ ...run, done: { text: 'Remis beansprucht', winner: null } })} />
          {player(lower)}
        </div>
        {blindRound && !done && <form className="blind-input" onSubmit={event => {
          event.preventDefault(); if (!notation.trim()) return; doMove(notation); setNotation('');
        }}><label><span>Zug eingeben</span><input aria-label="Zugnotation" value={notation} placeholder="zum Beispiel Sf3" onChange={event => setNotation(event.target.value)} /></label>
          <button className="primary" disabled={!notation.trim() || !interactive}>Spielen</button>
          <button className="tool" type="button" onClick={askFields}><Focus size={14} /> Felder abfragen</button></form>}
        <div className="board-footer"><span role="status" className={done || trainingComplete ? 'success-text' : ''}>
          {(done || trainingComplete) && <Check size={15}/>} {statusText}
          {run.mode === 'blind' && ply >= settings.blindPlies && ' Zeit zur Rekonstruktion.'}</span>
          <div className="inline-buttons">
            {settings.minutes > 0 && BOT_MODES.has(run.mode) && <span className="timer"><Clock3 size={14}/>{timeLabel(remaining)}</span>}
            {atHistory && turn === side && !drill && !blindRound && !run.returnTo &&
              <button className="tool" onClick={branch}>Ab hier spielen</button>}
            {atHistory && !done && <button className="tool" onClick={() => navigate(run.tip)}>Zur Live-Stellung</button>}
            {visual && !done && <button className="primary mini" onClick={beginRecall}>Abfrage starten</button>}
            {done && run.gameId && run.mode === 'play' && <button className="primary mini" onClick={() => loadGame(run.gameId)}>Partie analysieren</button>}
            {run.mode === 'puzzle' && !queue.length && Boolean(done) && <button className="primary mini" disabled={looking} onClick={() => loadPuzzle()}>{looking ? 'Suche läuft …' : 'Nächste Aufgabe'} <ArrowRight size={14}/></button>}
            {queue.length > 0 && <button className="primary mini" disabled={looking} onClick={nextStep}>{looking ? 'Suche läuft …' : typeof queue[0] === 'object' ? 'Weiter · ' + queue.length + ' offen' : 'Nächster Abschnitt'} <ChevronRight size={14}/></button>}
            {!done && !blindRound && !visual && !atHistory && !botTurn && !trainingComplete && !run.showHint && (['puzzle','review'].includes(run.mode) || settings.help) &&
              <IconButton icon={Lightbulb} label="Hinweis anzeigen" onClick={() => {
                setRun({ ...run, assisted: true, showHint: true });
                if (expected) toast('Der Pfeil zeigt den gesuchten Zug.');
              }} />}
            {['train','analysis'].includes(run.mode) && <IconButton icon={Bookmark} active={savedOpening} label="Variante im Repertoire speichern" onClick={saveOpening} />}
            {run.mode === 'analysis' && <IconButton icon={Download} label="PGN exportieren" onClick={() => API.exportGame({ tree: run.tree, headers: run.headers }).catch(errorToast)} />}
          </div>
        </div>
        {!settings.showMoves && completed}
      </section>
      {settings.showMoves && <Side quickLine={line=>start('train',{side,options:{...lineOptions(family,line),help:true}})} opening={family} turn={turn} botTurn={botTurn} deepen={()=>setDeeper({input})}
        onHover={move=>setHoverLine(move ? {input,move}: null)} analysisError={analysisError} reviewSide={reviewSide} setReviewSide={setReviewSide} reviewing={reviewing}
        summary={summary} rows={rows} round={completed || <RoundBar {...{ run, settings:{ ...settings, opening:family }, ply, trainingComplete, lineName, openGameSetup, stats }}
          startLine={line => start('train',{ side, options:{ ...lineOptions(family,line), help:true } })} />}
        onPractice={row => review({ id: 'mistake:' + run.gameId + ':' + row.id, payload: { kind:'partiefehler', topic:run.headers?.Opening || 'Eigene Partie',
          input: positionInput(run.tree,row.parent), best:[row.position.lines[0].uci[0]], played: row.played } },true)}
        newGame={() => openGameSetup()}  run={run} settings={settings} analysis={visibleAnalysis} pending={pending} focused={settings.workspaceFocus === 'moves'} onFocus={() => focusPane('moves')}
        feedback={feedbackCard} hiddenHints={hiddenHints} onNavigate={cursor => { if (canNavigate) navigate(cursor); }} onPv={moves => pv(moves)}
        showSettings={() => openSettings('training')} newTraining={() => openGameSetup('train')} mixed={mixed}
        account={meta.account} connect={() => openSettings('data')} input={input}
        explore={filter => API.explore({ ...filter, input })}
        busy={gameBusy} cancel={() => API.cancelReview()} onReview={gameReview} />}
    </main>}
{view === 'library' && <LibraryView stats={stats} games={meta.games} account={meta.account} importFile={() => importGame()} paste={bindModal('paste')}
      open={loadGame} onSync={synchronize} showSettings={() => openSettings('data')} settings={preferences} start={start}
      savedGames={repertoire} loadOpening={loadOpening} busy={gameBusy} />}
    {view === 'progress' && <ProgressView stats={stats} reviews={meta.reviews} review={review} games={meta.games} mixed={mixed} />}

    {view === 'settings' && <Settings section={settingsSection} selectSection={setSettingsSection}
      settings={preferences} set={update} tokenPage={() => API.lichessTokenPage().catch(errorToast)} back={returnFromSettings} backLabel={backLabel} account={meta.account}
      tutor={{ connection: tutorConnection, connecting: tutorConnecting, connect: connectTutor, disconnect: disconnectTutor,
        cancelConnect: () => API.tutorCancelConnect().catch(errorToast), manageUsage: () => API.tutorUsage().catch(errorToast) }}
      backup={() => API.backup().then(saved => { if (saved) toast('SQLite-Backup gespeichert.'); }).catch(errorToast)}
      connect={async token => {
        const account = await API.connect({ token });
        setMeta(previous => ({ ...previous, account }));
      }} disconnect={() => API.disconnect().then(() => setMeta(previous => ({ ...previous, account: null }))).catch(errorToast)} />}
    {modal === 'new-game' && <GameSetup initialMode={setupMode} defaults={preferences} position={chess.fen()}
      account={meta.account} onStart={start} onClose={dismiss} />}
    {modal === 'puzzle' && <PuzzleDialog loading={looking} stats={stats} filter={filter} setFilter={patch => setFilter(previous => ({ ...previous, ...patch }))}
      load={() => loadPuzzle()} onImport={puzzleImport} busy={puzzleBusy} onClose={dismiss} />}
    {modal === 'paste' && <Modal title="Stellung oder Partie importieren" onClose={dismiss}>
      <div className="modal-tabs"><button className={pasteType === 'pgn' ? 'is-active' : ''} onClick={() => { setPasteType('pgn'); setPasted(''); }}>PGN</button>
        <button className={pasteType === 'fen' ? 'is-active' : ''} onClick={() => { setPasteType('fen'); setPasted(''); }}>FEN</button></div>
      <textarea className="paste-area" value={pasted} onChange={event => setPasted(event.target.value)} aria-label={pasteType.toUpperCase()} placeholder={pasteType === 'pgn' ? 'PGN hier einfügen …' : START_FEN} />
      <div className="modal-footer"><span>Standardschach</span><button className="primary" disabled={!pasted.trim()} onClick={() => {
        if (pasteType === 'pgn') void importGame(pasted);
        else {
          try { setRun(createRun('analysis', { fen: pasted.trim() })); setModal(''); setView('desk'); }
          catch (error) { errorToast(error); }
        }
      }}>Importieren</button></div>
    </Modal>}
    {modal === 'reconstruct' && <Modal title="Stellung rekonstruieren" onClose={dismiss}>
      <div className="modal-scroll">
        {reconstruction ? <div className="fields"><strong>{reconstruction.length ? reconstruction.length + ' Felder mit Abweichungen' : 'Stellung vollständig richtig'}</strong>
          {reconstruction.map(item => <p key={item.square}>{item.square} · {item.expected ? COLOR[item.expected.color] + ' ' + PIECE_NAME[item.expected.type] : 'leer'}</p>)}
          <button className="tool" onClick={visual ? dismiss : () => setReconstruction(null)}>{visual ? 'Zum Brett' : 'Erneut versuchen'}</button></div> :
          <Reconstruction chess={chess} theme={settings.boardTheme} flipped={flipped} onResult={details => {
            setReconstruction(details);
            recordVisual(!details.length, { details }, { full: true }, 'Komplette Stellung', 'rekonstruktion:' + chess.fen());
          }} />}
      </div>
    </Modal>}
    {modal === 'blind-question' && challenge && <Modal title="Figurenstandorte" onClose={dismiss}>
      <form className="fields modal-scroll" onSubmit={checkFields}>
        <p>Auf welchen Feldern stehen diese Figuren? <strong>{challenge.name}</strong></p>
        <input aria-label="Felder" value={fieldAnswer} onChange={event => setFieldAnswer(event.target.value)} placeholder="zum Beispiel c1 f4" />
        <button className="primary" disabled={!fieldAnswer.trim()}>Antwort prüfen</button>
      </form>
    </Modal>}
    {notice && <div className="toast" role="status"><span>{notice}</span><IconButton icon={X} label="Meldung schließen" onClick={() => setNotice('')} /></div>}
  </div>;
}
