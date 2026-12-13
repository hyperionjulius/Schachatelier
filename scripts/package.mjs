import { packager } from '@electron/packager';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const outputs = await packager({
  dir: root, out: path.join(root, 'release', version), name: 'Schachatelier',
  overwrite: true, icon: path.join(root, 'resources', 'atelier.ico'), arch: 'x64', platform: 'win32', asar: true, extraResource: [path.join(root, 'resources', 'engine')],
  ignore: [/^\/(?:test|scripts|release|public|resources|vendor)(?:\/|$)/, /^\/\.git(?:\/|$)/, /^\/vite\.config\.mjs$/],
  win32metadata: { ProductName: 'Schachatelier', FileDescription: 'Privates Schachtraining' },
});
for (const output of outputs) console.log(path.join(output, 'Schachatelier.exe'));
