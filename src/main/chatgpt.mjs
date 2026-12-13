import { createChatGPT, CHATGPT_USAGE_URL } from '@siwc/local';
import path from 'node:path';

export const SOL_MODEL = 'gpt-6.2-sol';
export const SOL_LABEL = 'GPT‑6.2 Sol';
export const SOL_EFFORT = 'medium';

function credentialEncryption(storage) {
  function isAvailable() {
    return storage.isEncryptionAvailable() && (process.platform !== 'linux' ||
      ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(storage.getSelectedStorageBackend()));
  }
  function requireStorage() {
    if (!isAvailable()) throw new Error('Der geschützte Anmeldespeicher ist nicht verfügbar.');
  }
  return {
    id: 'electron-safe-storage-v1',
    isAvailable,
    encrypt(value) { requireStorage(); return storage.encryptString(value); },
    decrypt(value) { requireStorage(); return storage.decryptString(Buffer.from(value)); },
  };
}

export function createTutorConnection({ userData, storage, openExternal }) {
  const client = createChatGPT({
    appName: 'Schachatelier',
    appId: 'schachatelier',
    redirectPort: 0,
    sendHostId: true,
    storageDir: path.join(userData, 'chatgpt'),
    credentialEncryption: credentialEncryption(storage),
    openBrowser(url) {
      if (new URL(url).origin !== 'https://auth.openai.com') throw new Error('Ungültiges Ziel für die ChatGPT-Anmeldung.');
      return openExternal(url);
    },
  });
  let catalog = null;

  function statusOf(session) {
    return {
      status: session.status,
      sharing: session.sharing,
      label: session.identity?.email || session.identity?.name || '',
      hasSol: catalog && catalog.profileId === session.profileId ? catalog.hasSol : null,
    };
  }

  async function status() { return statusOf(await client.getSession()); }

  async function checkModels(signal = AbortSignal.timeout(12_000)) {
    const session = await client.getSession();
    if (!session.sharing || !session.profileId) return statusOf(session);
    if (catalog?.profileId === session.profileId && catalog.until > Date.now()) return statusOf(session);
    try {
      const models = await client.listModels({ signal });
      catalog = { profileId: session.profileId, hasSol: models.some(model => model.slug === SOL_MODEL), until: Date.now() + 10 * 60_000 };
    } catch {
      signal.throwIfAborted();
      catalog = null;
    }
    return statusOf(await client.getSession());
  }

  return {
    status,
    async connect() {
      const session = await client.getSession();
      catalog = null;
      await client.signIn({ profileId: session.profileId, reconsent: Boolean(session.profileId) });
      return checkModels();
    },
    cancel() { client.cancelSignIn(); },
    async disconnect() {
      catalog = null;
      await client.disconnect();
      return status();
    },
    manageUsage() { return openExternal(CHATGPT_USAGE_URL); },
    async ask({ input, instructions, abort }) {
      const timeout = AbortSignal.timeout(12_000);
      const signal = abort ? AbortSignal.any([timeout, abort]) : timeout;
      const connection = await checkModels(signal);
      signal.throwIfAborted();
      if (!connection.sharing) return { unavailable: 'signin' };
      if (connection.hasSol === false) return { unavailable: 'model' };
      try {
        const { text } = await client.streamResponse({
          model: SOL_MODEL,
          reasoningEffort: SOL_EFFORT,
          input,
          instructions,
          signal,
        });
        return { text };
      } catch (error) {
        signal.throwIfAborted();
        throw error;
      }
    },
  };
}
