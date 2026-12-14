// Gemeinsame Helfer für alle Aufrufe an lichess.org (REST und ndjson-Streams).

export const LICHESS_URL = 'https://lichess.org';
export const EXPLORER_URL = 'https://explorer.lichess.org';
export const LICHESS_TOKEN_SECRET = 'lichess_token';
// Lichess verlangt einen aussagekräftigen User-Agent (ohne persönliche Daten)
export const USER_AGENT = 'Schachatelier/1.0 (self-hosted chess trainer)';

export const REQUEST_TIMEOUT_MS = 10_000;

/** Fehler mit HTTP-Status, den der Server direkt an den Browser weitergibt */
export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function formBody(form) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(form)) {
    if (v === undefined || v === null || v === '') continue;
    p.set(k, String(v));
  }
  return p.toString();
}

/** Liest die Fehlermeldung von Lichess ({ error: "…" } oder Text) */
export async function lichessErrorMessage(res) {
  try {
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      if (typeof j?.error === 'string') return j.error;
      if (j?.error && typeof j.error === 'object') return Object.values(j.error).flat().join(' ');
      if (typeof j?.message === 'string') return j.message;
    } catch {
      // kein JSON
    }
    return text.slice(0, 200) || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

function friendlyStatus(status, message) {
  if (status === 401) return 'Lichess hat den Zugang abgelehnt – bitte Lichess neu verbinden.';
  if (status === 403) return `Lichess erlaubt das nicht (fehlende Berechtigung?): ${message}`;
  if (status === 429) return 'Lichess bittet um eine kurze Pause – in einer Minute nochmal versuchen.';
  return message;
}

/**
 * Ein Aufruf an Lichess. Liefert JSON (oder Text) bzw. wirft einen Fehler mit Status.
 * opts: method, token, form (x-www-form-urlencoded), json, text, accept, timeout, base, signal
 */
export async function lichessFetch(fetchImpl, path, opts = {}) {
  const controller = new AbortController();
  const timeout = opts.timeout ?? REQUEST_TIMEOUT_MS;
  const timer = timeout > 0 ? setTimeout(() => controller.abort(), timeout) : null;
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort);
  const headers = { 'User-Agent': USER_AGENT, Accept: opts.accept ?? 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body;
  if (opts.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = formBody(opts.form);
  } else if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.text !== undefined) {
    headers['Content-Type'] = 'text/plain';
    body = opts.text;
  }
  const url = path.startsWith('http') ? path : `${opts.base ?? LICHESS_URL}${path}`;
  try {
    const res = await fetchImpl(url, { method: opts.method ?? 'GET', headers, body, signal: controller.signal });
    if (!res.ok) {
      const msg = await lichessErrorMessage(res);
      throw httpError(res.status === 401 || res.status === 403 || res.status === 404 || res.status === 400 || res.status === 429 ? res.status : 502, friendlyStatus(res.status, msg));
    }
    if (opts.raw) return res;
    const text = await res.text();
    if (!text.trim()) return {};
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw httpError(504, 'Lichess antwortet nicht (Zeitüberschreitung).');
    if (typeof err?.status === 'number') throw err;
    throw httpError(502, 'Lichess ist gerade nicht erreichbar.');
  } finally {
    if (timer) clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/** Öffnet einen ndjson-Stream (ohne Zeitlimit). Wirft bei HTTP-Fehlern. */
export async function openStream(fetchImpl, path, { token, method = 'GET', form, signal } = {}) {
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/x-ndjson' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = formBody(form);
  }
  const res = await fetchImpl(`${LICHESS_URL}${path}`, { method, headers, body, signal });
  if (!res.ok) {
    const msg = await lichessErrorMessage(res);
    throw httpError(res.status === 401 || res.status === 400 || res.status === 404 || res.status === 429 ? res.status : 502, friendlyStatus(res.status, msg));
  }
  return res;
}

/** Liest einen ndjson-Body Zeile für Zeile als Objekte (leere Keep-alive-Zeilen werden übersprungen). */
export async function* ndjson(res) {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          yield JSON.parse(line);
        } catch {
          // kaputte Zeile überspringen
        }
      }
    }
    const rest = buf.trim();
    if (rest) {
      try {
        yield JSON.parse(rest);
      } catch {
        // ignorieren
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // schon freigegeben
    }
  }
}

/** Schätzt die Lichess-Spielgeschwindigkeit wie Lichess selbst (Grundzeit + 40 × Inkrement). */
export function speedOf(limitSeconds, incrementSeconds) {
  const total = limitSeconds + 40 * incrementSeconds;
  if (total < 30) return 'ultraBullet';
  if (total < 180) return 'bullet';
  if (total < 480) return 'blitz';
  if (total < 1500) return 'rapid';
  return 'classical';
}

/** Server-Sent-Events-Verbindung zum Browser öffnen */
export function openSse(req, res, onClose) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': verbunden\n\n');
  const ping = setInterval(() => {
    if (!res.writableEnded) res.write(': ping\n\n');
  }, 25_000);
  ping.unref?.();
  let closed = false;
  const send = (event, data) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(ping);
    onClose?.();
  };
  req.on('close', close);
  res.on('close', close);
  return { send, end: () => { close(); if (!res.writableEnded) res.end(); } };
}

/** Wartezeit, die beim Herunterfahren abgebrochen wird */
export function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    t.unref?.();
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}
