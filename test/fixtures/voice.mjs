export async function installVoiceFixture(app) {
  await app.evaluate(() => {
    const { EventEmitter } = process.getBuiltinModule('node:events');
    const { Writable, PassThrough } = process.getBuiltinModule('node:stream');
    const subprocess = process.getBuiltinModule('node:child_process');
    const { syncBuiltinESMExports } = process.getBuiltinModule('node:module');
    const nativeSpawn = subprocess.spawn;
    const calls = [];
    let prompted = false;

    subprocess.spawn = function (file, args, options) {
      const encoded = args?.[args.indexOf('-EncodedCommand') + 1];
      if (!file.toLowerCase().endsWith('powershell.exe') || !args?.includes('-EncodedCommand')
        || !Buffer.from(encoded, 'base64').toString('utf16le').includes('System.Speech')) {
        return nativeSpawn(file, args, options);
      }
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stdin = new Writable({ write(bytes, encoding, done) {
        const { op, text } = JSON.parse(String(bytes));
        calls.push(op === 'listen' ? { op } : { op, text });
        done();
        if (op === 'listen' && prompted) return;
        const answer = op === 'listen' ? { text: 'Wie war mein letzter Zug?' } : { spoken: true };
        if (op === 'listen') prompted = true;
        queueMicrotask(() => { if (!child.stdout.destroyed) child.stdout.write(JSON.stringify(answer) + '\n'); });
      } });
      child.kill = () => {
        calls.push({ op: 'stop' });
        child.stdout.destroy();
        child.emit('exit', 0);
        return true;
      };
      return child;
    };
    syncBuiltinESMExports();
    globalThis.voiceFixture = { calls: () => calls };
  });
}
