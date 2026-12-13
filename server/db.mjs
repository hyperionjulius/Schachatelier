import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const SECRET_PREFIX = 'secret:';
const CIPHER_ALGO = 'aes-256-gcm';

function resolveEncryptionKey(dataDir, env = process.env) {
  if (env?.APP_SECRET && String(env.APP_SECRET).trim().length > 0) {
    return createHash('sha256').update(String(env.APP_SECRET)).digest();
  }

  const secretPath = path.join(dataDir, '.secret');
  if (existsSync(secretPath)) {
    const raw = readFileSync(secretPath, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    if (raw.length > 0) {
      return createHash('sha256').update(raw).digest();
    }
  }

  const key = randomBytes(32);
  writeFileSync(secretPath, key.toString('hex') + '\n', { mode: 0o600 });
  try {
    chmodSync(secretPath, 0o600);
  } catch {
    // Windows may ignore POSIX chmod
  }
  return key;
}

function encryptValue(plaintext, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER_ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptValue(payload, key) {
  if (typeof payload !== 'string' || !payload.startsWith('v1:')) return null;
  const parts = payload.split(':');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = createDecipheriv(CIPHER_ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function openDatabase(dataDir, env = process.env) {
  const resolvedDir = path.resolve(dataDir);
  mkdirSync(resolvedDir, { recursive: true });

  const primaryDbPath = path.join(resolvedDir, 'selfchess.sqlite');
  const legacyDbPath = path.join(resolvedDir, 'schachatelier.sqlite');
  const dbPath = !existsSync(primaryDbPath) && existsSync(legacyDbPath) ? legacyDbPath : primaryDbPath;
  const db = new DatabaseSync(dbPath);
  const encryptionKey = resolveEncryptionKey(resolvedDir, env);

  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cache (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tutor_chats (
      id TEXT PRIMARY KEY,
      session_key TEXT NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      source TEXT,
      evidence TEXT,
      at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tutor_chats_session_at
      ON tutor_chats (session_key, at);
  `);

  const stmtGetKv = db.prepare('SELECT value, updated FROM kv WHERE key = ?');
  const stmtSetKv = db.prepare(`
    INSERT INTO kv (key, value, updated)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = excluded.updated
  `);
  const stmtDeleteKv = db.prepare('DELETE FROM kv WHERE key = ?');

  const stmtGetCache = db.prepare('SELECT value, updated FROM cache WHERE key = ?');
  const stmtSetCache = db.prepare(`
    INSERT INTO cache (key, value, updated)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = excluded.updated
  `);

  const stmtAddTutor = db.prepare(`
    INSERT INTO tutor_chats (id, session_key, role, text, source, evidence, at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetTutor = db.prepare(`
    SELECT id, session_key, role, text, source, evidence, at
    FROM tutor_chats
    WHERE session_key = ?
    ORDER BY at DESC, rowid DESC
    LIMIT ?
  `);
  const stmtClearTutor = db.prepare('DELETE FROM tutor_chats WHERE session_key = ?');

  let closed = false;

  return {
    dbPath,

    getKv(key) {
      const row = stmtGetKv.get(String(key));
      return row ? row.value : null;
    },

    setKv(key, value) {
      const now = Date.now();
      stmtSetKv.run(String(key), String(value), now);
      return now;
    },

    deleteKv(key) {
      const res = stmtDeleteKv.run(String(key));
      return Number(res.changes) > 0;
    },

    getSecret(name) {
      const stored = this.getKv(SECRET_PREFIX + String(name));
      if (stored === null) return null;
      return decryptValue(stored, encryptionKey);
    },

    setSecret(name, plaintext) {
      const encrypted = encryptValue(plaintext, encryptionKey);
      return this.setKv(SECRET_PREFIX + String(name), encrypted);
    },

    deleteSecret(name) {
      return this.deleteKv(SECRET_PREFIX + String(name));
    },

    getCache(key) {
      const row = stmtGetCache.get(String(key));
      if (!row) return null;
      return { value: row.value, updated: row.updated };
    },

    setCache(key, value) {
      const now = Date.now();
      const serialized = typeof value === 'string' ? value : JSON.stringify(value);
      stmtSetCache.run(String(key), serialized, now);
      return now;
    },

    addTutorMessage({ id, sessionKey, role, text, source = null, evidence = null, at = Date.now() }) {
      const msgId = id || randomUUID();
      const serializedEvidence =
        evidence === null || evidence === undefined
          ? null
          : typeof evidence === 'string'
            ? evidence
            : JSON.stringify(evidence);
      stmtAddTutor.run(msgId, String(sessionKey), String(role), String(text), source, serializedEvidence, at);
      return {
        id: msgId,
        sessionKey: String(sessionKey),
        role: String(role),
        text: String(text),
        source,
        evidence: evidence ?? null,
        at,
      };
    },

    getTutorHistory(sessionKey, limit = 100) {
      const rows = stmtGetTutor.all(String(sessionKey), Math.max(1, Math.min(500, Number(limit) || 100)));
      return rows.reverse().map((row) => {
        let parsedEvidence = null;
        if (row.evidence) {
          try {
            parsedEvidence = JSON.parse(row.evidence);
          } catch {
            parsedEvidence = row.evidence;
          }
        }
        return {
          id: row.id,
          sessionKey: row.session_key,
          role: row.role,
          text: row.text,
          source: row.source,
          evidence: parsedEvidence,
          at: row.at,
        };
      });
    },

    clearTutorHistory(sessionKey) {
      const res = stmtClearTutor.run(String(sessionKey));
      return Number(res.changes);
    },

    async createBackupBuffer() {
      const tmpFile = path.join(
        os.tmpdir(),
        `selfchess-backup-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}.sqlite`,
      );
      try {
        await backup(db, tmpFile);
        return readFileSync(tmpFile);
      } finally {
        for (const suffix of ['', '-wal', '-shm']) {
          try {
            unlinkSync(tmpFile + suffix);
          } catch {
            // ignore missing temp files
          }
        }
      }
    },

    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
