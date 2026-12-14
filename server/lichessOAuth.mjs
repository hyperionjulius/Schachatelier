// „Mit Lichess verbinden“: OAuth2 Authorization Code Flow mit PKCE.
// Lichess braucht keine App-Registrierung (öffentlicher Client, frei gewählte client_id).
// Der Server erzeugt code_verifier/state, tauscht den Code gegen einen Token und speichert ihn verschlüsselt.

import { createHash, randomBytes } from 'node:crypto';
import { LICHESS_TOKEN_SECRET, LICHESS_URL, httpError, lichessFetch } from './lichessApi.mjs';
import { WANTED_SCOPES, setTokenMeta } from './lichess.mjs';

export const OAUTH_CLIENT_ID = 'schachatelier';
const PENDING_TTL_MS = 10 * 60 * 1000;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Öffentliche Adresse der App, unter der Lichess zurückleiten soll */
export function publicOrigin(req, env = process.env) {
  const fixed = String(env?.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1').split(',')[0].trim();
  if (!/^[a-zA-Z0-9.\-:[\]]+$/.test(host)) throw httpError(400, 'Ungültiger Host');
  return `${proto === 'https' ? 'https' : 'http'}://${host}`;
}

export function createLichessOAuth({ db, fetchImpl, env, onToken }) {
  const pending = new Map(); // state -> { verifier, redirectUri, at }

  function prune() {
    const now = Date.now();
    for (const [k, v] of pending) if (now - v.at > PENDING_TTL_MS) pending.delete(k);
  }

  /** Adresse der Lichess-Anmeldeseite */
  function start(req) {
    prune();
    const origin = publicOrigin(req, env);
    const redirectUri = `${origin}/api/lichess/oauth/callback`;
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(18));
    pending.set(state, { verifier, redirectUri, at: Date.now() });
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: OAUTH_CLIENT_ID,
      redirect_uri: redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      scope: WANTED_SCOPES.join(' '),
      state,
    });
    return `${LICHESS_URL}/oauth?${q.toString()}`;
  }

  /** Rückkehr von Lichess: Code gegen Token tauschen. Liefert die Zieladresse in der App. */
  async function callback(url) {
    const error = url.searchParams.get('error');
    const state = url.searchParams.get('state') || '';
    const entry = pending.get(state);
    pending.delete(state);
    if (error) {
      const msg = error === 'access_denied' ? 'Verbindung auf Lichess abgelehnt.' : url.searchParams.get('error_description') || error;
      return `/lichess?oauth=error&msg=${encodeURIComponent(msg)}`;
    }
    if (!entry) return `/lichess?oauth=error&msg=${encodeURIComponent('Anmeldung abgelaufen – bitte nochmal verbinden.')}`;
    const code = url.searchParams.get('code') || '';
    if (!code) return `/lichess?oauth=error&msg=${encodeURIComponent('Lichess hat keinen Code geschickt.')}`;
    try {
      const res = await lichessFetch(fetchImpl, '/api/token', {
        method: 'POST',
        form: {
          grant_type: 'authorization_code',
          code,
          code_verifier: entry.verifier,
          redirect_uri: entry.redirectUri,
          client_id: OAUTH_CLIENT_ID,
        },
      });
      const token = typeof res?.access_token === 'string' ? res.access_token : '';
      if (!token) throw new Error('Kein Token erhalten');
      db.setSecret(LICHESS_TOKEN_SECRET, token);
      const expiresIn = Number(res.expires_in);
      setTokenMeta(db, { via: 'oauth', at: Date.now(), expiresAt: Number.isFinite(expiresIn) ? Date.now() + expiresIn * 1000 : null });
      onToken?.();
      return '/lichess?oauth=ok';
    } catch (err) {
      return `/lichess?oauth=error&msg=${encodeURIComponent(err?.message || 'Token-Tausch fehlgeschlagen')}`;
    }
  }

  /** Token bei Lichess widerrufen (best effort) */
  async function revoke(token) {
    if (!token) return;
    try {
      await lichessFetch(fetchImpl, '/api/token', { method: 'DELETE', token, timeout: 4000 });
    } catch {
      // egal – lokal wird er trotzdem gelöscht
    }
  }

  return { start, callback, revoke };
}
