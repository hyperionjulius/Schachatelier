const { contextBridge, ipcRenderer } = require('electron');
const invoke = channel => value => ipcRenderer.invoke(channel, value);
const listen = channel => callback => {
  const listener = (_, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
contextBridge.exposeInMainWorld('atelier', {
  catalog: invoke('app:catalog'), bootstrap: invoke('app:bootstrap'), settings: invoke('app:settings'),
  draft: invoke('app:draft'), chat: invoke('app:chat'), backup: invoke('app:backup'), repertoire: invoke('app:repertoire'),
  status: invoke('engine:status'), analyze: invoke('engine:analyze'), cancel: invoke('engine:cancel'),
  feedback: invoke('engine:feedback'), play: invoke('engine:play'), cancelPlay: invoke('engine:cancel-play'),
  onAnalysis: listen('engine:progress'),
  tutorStatus: invoke('tutor:status'), tutorConnect: invoke('tutor:connect'), tutorCancelConnect: invoke('tutor:cancel-connect'),
  tutorDisconnect: invoke('tutor:disconnect'), tutorUsage: invoke('tutor:usage'), ask: invoke('tutor:ask'),
  onTutorPreview: listen('tutor:preview'), voiceListen: invoke('voice:listen'),
  onSpeech: listen('voice:event'), voiceCut: invoke('voice:cut'), cancelAsk: invoke('tutor:cancel'),
  voiceSpeak: invoke('voice:speak'), voiceStop: invoke('voice:stop'),
  importGame: invoke('game:import'), loadGame: invoke('game:load'), saveGame: invoke('game:save'),
  exportGame: invoke('game:export'), reviewGame: invoke('game:review'), cancelReview: invoke('game:cancel-review'), onGameProgress: listen('game:progress'),
  searchGames: invoke('game:search'), cancelPuzzle: invoke('puzzle:cancel'),
  puzzle: invoke('puzzle:next'), importPuzzles: invoke('puzzle:import'), onPuzzleProgress: listen('puzzle:progress'),
  attempt: invoke('review:add'), reviews: invoke('review:get'),
  lichessTokenPage: invoke('lichess:token-page'), connect: invoke('lichess:connect'), disconnect: invoke('lichess:disconnect'),
  sync: invoke('lichess:sync'), explore: invoke('lichess:explore'),
});
