import React, { useEffect, useRef } from 'react';
import { Square, Headphones, Copy, History, MessageSquarePlus, ArrowUp, BookOpen, CircleHelp, Link2, Maximize2, MessageSquare, Mic, MicOff, Minimize2, Pause, Play, Sparkles } from 'lucide-react';
import { IconButton } from './ui.jsx';

const SUGGESTIONS = [
  { icon: Sparkles, text: 'Was ist der Plan?', prompt: 'Was ist ein guter Plan in dieser Stellung? Gib mir erst einen Hinweis.' },
  { icon: CircleHelp, text: 'Was droht?', prompt: 'Welche unmittelbare Drohung sollte ich in dieser Stellung prüfen?' },
  { icon: BookOpen, text: 'Letzten Zug prüfen', prompt: 'Erkläre mir meinen letzten Zug und frage mich nach meiner Absicht, falls er schlechter war.', compare: true },
];

const VOICE_PHASE = { starting:'Verbindet …', listening: 'Hört zu', thinking: 'Prüft die Stellung', speaking: 'Spricht' };
const MODEL = 'GPT‑6.2 Sol · Medium';

export function TutorConnection({ connection, connecting, connect, cancelConnect, disconnect, manageUsage }) {
  const available = connection.sharing && connection.hasSol !== false;
  return <section className="tutor-connection" aria-label="ChatGPT-Verbindung">
    <strong>{MODEL}</strong>
    {connection.status === 'loading' ? <p>ChatGPT-Verbindung wird geprüft …</p> :
      connecting ? <><p>Bestätige die Verbindung im Browser.</p>
        <button type="button" className="tool" onClick={cancelConnect}>Anmeldung abbrechen</button></> :
      available ? <>
        {connection.label && <p className="connection-account">{connection.label}</p>}
        <div className="inline-buttons">
          <button type="button" className="tool" onClick={manageUsage}>Nutzung verwalten</button>
          <button type="button" className="tool" onClick={disconnect}>Verbindung trennen</button>
        </div></> :
      <><p>{connection.hasSol === false ? 'Sol ist für diesen ChatGPT-Zugang gerade nicht verfügbar.' :
        'Nutze deinen ChatGPT-Tarif für GPT-Antworten.'}</p>
        <div className="inline-buttons">
          <button type="button" className="tool" onClick={connect}><Link2 size={13} /> Mit ChatGPT anmelden</button>
          {connection.status === 'connected' && manageUsage && <button type="button" className="text-button" onClick={manageUsage}>Nutzung verwalten</button>}
          {connection.status === 'connected' && disconnect && <button type="button" className="text-button" onClick={disconnect}>Verbindung trennen</button>}
        </div></>}
  </section>;
}

export default function Tutor({ setVoiceProvider, marker, cancel, session, lesson, hiddenHints, hasMove, enabledSetting, clear, voice, voiceUsesCloud, preview, focused, onFocus, chat, draft, send, loading, enabled, provider, connection, connecting, connect, cancelConnect, onToggle, onLine }) {
  const [text,changeText] = React.useState(draft.current);
  function setText(value) { draft.current=value; changeText(value); }
  const [copied, setCopied] = React.useState(null);
  const [history, setHistory] = React.useState(false);
  const recent = chat.filter(item => item.session === session);
  const old = chat.filter(item => item.session !== session);
  const visible = history ? old : recent;
  const list = useRef(null);
  useEffect(() => { setHistory(false); },[session]);
  const inputRef = useRef(null);
  const wantsCloud = provider === 'chatgpt';
  const voiceActive = voice.phase !== 'off';
  const canWrite = enabled && !voiceActive && !history;
  const onlineTutor = wantsCloud && connection.sharing && connection.hasSol !== false;
  useEffect(() => { const el=list.current; if(el) el.scrollTop=el.scrollHeight; }, [chat,loading,preview,history,hiddenHints]);

  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = Math.min(175, field.scrollHeight + 2) + 'px';
  }, [text, focused]);

  const submit = (value, compare = false) => {
    if (!value.trim() || loading || !canWrite) return;
    if (send(value.trim(), compare)) { if(value===text)setText(''); inputRef.current?.focus(); }
  };
  return <aside className="tutor panel" aria-label="Schachtutor">
    <div className="panel-title tutor-title">
      <div className="tutor-icon"><MessageSquare size={19} strokeWidth={1.8} /></div>
      <div><h2>Schachtutor</h2><p><i className={'signal ' + (onlineTutor || !wantsCloud ? 'ready' : '')} />
        { onlineTutor ? MODEL : 'Lokale Engine-Hinweise'}</p></div>
      <div className="spacer" />
      <IconButton icon={focused ? Minimize2 : Maximize2} active={focused} label={focused ? 'Tutor verkleinern' : 'Tutor vergrößern'} onClick={onFocus} />
      {!hiddenHints && chat.length > recent.length && <IconButton icon={History} active={history} label={history ? 'Zur aktuellen Runde' : 'Frühere Nachrichten'} onClick={() => setHistory(!history)}/>}
      {recent.length > 0 && !hiddenHints && !loading && !voiceActive && <IconButton icon={MessageSquarePlus} label="Neues Gespräch" onClick={clear}/>}
      {onToggle && !hiddenHints && <IconButton icon={enabledSetting ? Pause : Play} label={enabledSetting ? 'Tutor pausieren' : 'Tutor aktivieren'} onClick={onToggle} />}
    </div>
    {!hiddenHints && <div className="chat-ribbon">
      <span>{history ? 'Gesprächsarchiv' : marker}</span>
      {history ? <button onClick={()=>setHistory(false)}>Zurück zum Chat</button>
        : old.length>0 ? <button onClick={()=>setHistory(true)}>Verlauf · {old.length}</button>
        : <small>{enabled ? 'Aktuelle Runde' : 'Pausiert'}</small>}
    </div>}
    <div className="tutor-messages" ref={list} role="log" aria-label="Tutor-Unterhaltung">
      {hiddenHints ? <div className="tutor-welcome"><BookOpen size={24}/><h3>Dein Zug zählt</h3>
        <p>Der Tutor und die Analyse pausieren während dieser Übung.</p></div> : !visible.length && <div className="tutor-welcome">
        <span className="tutor-symbol"><MessageSquare size={25}/></span>
        <h3>{enabled ? lesson ? 'Was ist dein Plan?' : 'Frag mich zur Stellung' : 'Tutor pausiert'}</h3>
        <p>{enabled ? lesson || 'Wir können Drohungen prüfen oder deinen letzten Zug vergleichen.' : 'Du kannst den Chat fortsetzen oder direkt mit Voice sprechen.'}</p>
      </div>}
      {!hiddenHints && !history && !visible.length && old.length>0 && <button className="last-chat" onClick={()=>setHistory(true)}>
        <small>Letztes Gespräch</small><span>{old.at(-1)?.text}</span></button>}
      {!hiddenHints && visible.map((item, index) => <div key={index} className={'chat-entry ' + item.role}>
        {item.role === 'assistant' && <span className="bubble-avatar"><Sparkles size={14} /></span>}
        <div className="bubble">
          {item.role==='user' && <small className="chat-marker">{item.spoken ? 'Voice · ' : ''}{item.marker || (history ? 'Frühere Runde' : 'Du')}</small>}
          {item.notice && <small className="tutor-notice">{item.notice}</small>}
          <p>{item.text}</p>
          {item.cancelled && <small className="chat-source">Anfrage abgebrochen</small>}
          {item.lines?.length > 0 && <div className="evidence-lines">{item.lines.map(line =>
            <button type="button" className="evidence" onClick={() => onLine?.(item.input, line.uci)} title="Belegte Folge am Brett ansehen" key={line.id}>
              {line.san.slice(0, 4).join(' · ')} <small>{line.score}</small>
            </button>
          )}</div>}
          {item.source && <div className="chat-sign"><small className="chat-source">{item.source}</small>
            <button type="button" aria-label="Antwort kopieren" title="Antwort kopieren" onClick={async()=>{try{await navigator.clipboard.writeText(item.text);setCopied(item)}catch{setCopied(false)}}}>{copied===item?'Kopiert':<Copy size={12}/>}</button></div>}
          {item.retry && <button className="text-button" disabled={!canWrite||loading} onClick={()=>submit(item.retry)}>Erneut versuchen</button>}
        </div>
      </div>)}
      {!hiddenHints && loading && <div className="chat-entry assistant"><span className="bubble-avatar"><Sparkles size={14} /></span>
        <div className="bubble">
          {preview && <div className="tutor-preview" aria-label="Vorläufiger Stockfish-Hinweis">
            <small>{preview.source}</small><p>{preview.text}</p>
          </div>}
          <div className="waiting"><span /> <span /> <span /><small>{preview ? ' ChatGPT antwortet' : ' Tutor prüft die Stellung'}</small></div>
        </div></div>}
    </div>
    <div className="tutor-foot">
      {!hiddenHints && !enabledSetting && !voiceActive && <button type="button" className="resume-chat" onClick={onToggle}><Play size={15}/> Chat fortsetzen</button>}
      <div className="suggestions" hidden={history || hiddenHints}>{SUGGESTIONS.map(({ icon: Icon, text, prompt, compare }) =>
        <button key={text} className="suggestion" disabled={loading || !canWrite || compare && !hasMove} onClick={() => submit(prompt, compare)}><Icon size={13} />{text}</button>)}</div>
      <div className="tutor-tools">
    <div className="voice-panel" hidden={hiddenHints} data-active={voiceActive}>
      <div className="voice-row">
        <button type="button" className="voice-switch" onClick={() => {setHistory(false);if(!enabledSetting&&!voiceActive)onToggle();void voice.toggle()}} disabled={!voiceActive && (hiddenHints || loading)}
          aria-pressed={voiceActive} aria-label={voiceActive ? 'Voice-Tutor stoppen' : 'Voice-Tutor starten'}>
          {voiceActive ? <MicOff size={16} /> : <Mic size={16} />}<strong>{voiceActive ? 'Beenden' : 'Voice-Tutor'}</strong>
        </button>
        {!voiceActive && !hiddenHints && onlineTutor && <select aria-label="Antworten im Sprachchat" className="voice-provider"
          value={voiceUsesCloud ? 'tutor':'stockfish'} onChange={event=>setVoiceProvider(event.target.value)}>
          <option value="stockfish">Stockfish · lokal</option><option value="tutor">ChatGPT · Sol</option>
        </select>}
        {voiceActive && <span className="voice-status" role="status"><i className="signal ready" />{VOICE_PHASE[voice.phase]}</span>}
        {['speaking','thinking'].includes(voice.phase) && <button className="cut" type="button" onClick={voice.interrupt}>Unterbrechen</button>}
      </div>
      {!voiceActive && voiceUsesCloud && !hiddenHints && <small className="voice-detail">Beim Start gehen erkannte Fragen, Stellung und kurzer Chatverlauf an OpenAI.</small>}
      {voiceActive && <div className="live-transcript" aria-live="polite"><Headphones size={17}/><span>{voice.transcript || 'Du kannst jederzeit dazwischenreden.'}</span></div>}
      {voiceActive && <small className="voice-detail">{voiceUsesCloud ? 'Audio bleibt lokal. Fragen, Stellung und kurzer Verlauf gehen an OpenAI.'
        : 'Sprich eine Frage zur Stellung. Audio und Antworten bleiben lokal.'}</small>}
      {voice.error && <p className="voice-error" role="alert">{voice.error}</p>}
    </div>
    {wantsCloud && !onlineTutor && <div className="tutor-connect-area">
      {connecting ? <button className="text-button" onClick={cancelConnect}>Anmeldung abbrechen</button> :
        <button className="connect-link" aria-label="Mit ChatGPT anmelden" onClick={connect}><Link2 size={14}/> Mit ChatGPT anmelden</button>}
    </div>}
      </div>
      {!voiceActive && !history && !hiddenHints && <form className="chat-input" onSubmit={event => { event.preventDefault(); submit(text); }}>
        <textarea ref={inputRef} value={text} onChange={event => setText(event.target.value)} placeholder={voiceActive ? 'Voice-Tutor läuft …' : enabled ? 'Nachricht an den Tutor …' : 'Tutor pausiert'}
          disabled={!enabled} aria-label="Nachricht an den Tutor" rows={3} maxLength={2000}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(text); } }} />
        <div className="composer-actions">
          <small>{onlineTutor ? 'Frage, Stellung und Verlauf an OpenAI' : 'Stockfish 19'}</small>
          {loading ? <button type="button" aria-label="Antwort stoppen" title="Antwort stoppen" className="send" onClick={cancel}><Square size={14} fill="currentColor"/></button> : <button type="submit" className="send" disabled={loading || !text.trim() || !canWrite} aria-label="Nachricht senden"><ArrowUp size={18} /></button>}
        </div>
      </form>}
    </div>
  </aside>;
}
