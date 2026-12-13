import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';

export class WindowsVoice {
  sequence = 0;
  cut() {
    if (!this.child) return;
    if (this.pending?.op === 'speak') this.pending.finish(null, {cancelled:true});
    this.child.stdin.write('{"op":"cut"}\n');
  }

  run(op, text) {
    if (process.platform !== 'win32') throw new Error('Der Sprachmodus benötigt Windows.');
    if (this.pending) throw new Error('Der Sprachmodus verarbeitet bereits einen Beitrag.');
    const child = this.child || this.start();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const finish = (error, result) => {
        if (this.pending?.finish !== finish) return;
        clearTimeout(timeout);
        this.pending = null;
        if (error) reject(error); else resolve(result);
      };
      const timeout = setTimeout(() => {
        finish(new Error('Die Windows-Sprachfunktion hat nicht rechtzeitig geantwortet.'));
        this.stop();
      }, 25_000);
      this.pending = { finish, id, op };
      child.stdin.write(JSON.stringify({ op, text, id }) + '\n', error => { if (error) finish(error); });
    });
  }

  start() {
    const script = readFileSync(new URL('./windows-voice.ps1', import.meta.url), 'utf8');
    const powershell = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
    const child = spawn(powershell, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.child = child;
    createInterface({ input: child.stdout }).on('line', line => {
      if (this.child !== child) return;
      try {
        const response = JSON.parse(line);
        if (response.kind) { this.notify?.(response); return; }
        if (!this.pending || response.id && response.id !== this.pending.id) return;
        this.pending.finish(response.error ? new Error(response.error) : null, response);
      } catch {
        this.pending?.finish(new Error('Ungültige Antwort von der Windows-Sprachfunktion.'));
        this.stop();
      }
    });
    const disconnected = () => {
      if (this.child !== child) return;
      this.child = null;
      this.notify?.({ kind:'ended', error:'Die Spracherkennung wurde beendet. Bitte starte Voice erneut.' });
      this.pending?.finish(new Error('Die Windows-Sprachfunktion konnte nicht gestartet werden.'));
    };
    child.stdin.on('error', disconnected);
    child.once('error', disconnected);
    child.once('exit', disconnected);
    return child;
  }

  stop() {
    const child = this.child;
    this.child = null;
    this.pending?.finish(null, { cancelled: true });
    child?.kill();
  }
}
