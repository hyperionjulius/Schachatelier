// Packt alles, was der Server zum Bauen braucht, in schachatelier.tar.gz
// Ablauf: npm run pack → scp auf den Server → entpacken → docker compose up -d --build
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = path.resolve('schachatelier.tar.gz');
const FILES = [
  'Dockerfile', 'docker-compose.yml', '.dockerignore', '.env.example',
  'package.json', 'package-lock.json', 'index.html', 'vite.config.ts',
  'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json',
  'src', 'public', 'server', 'README.md', 'THIRD_PARTY.md',
];
const EXTRA = { 'scripts/selfchess-uebernehmen.sh': 'selfchess-uebernehmen.sh' };
// Ohne diese Dateien baut das Image nicht bzw. der Explorer bleibt leer
const REQUIRED = ['src/data/courses.ts', 'src/data/endgames.ts', 'public/data/openings.json', 'server/index.mjs'];
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|css|html|md|svg|yml|yaml|sh|webmanifest|txt)$|^(Dockerfile|\.dockerignore|\.env\.example)$/;

const missing = REQUIRED.filter((f) => !existsSync(f));
if (missing.length) {
  console.error(`Fehlende Dateien: ${missing.join(', ')}`);
  process.exit(1);
}

const stage = mkdtempSync(path.join(os.tmpdir(), 'schachatelier-pack-'));
try {
  for (const f of FILES) cpSync(f, path.join(stage, f), { recursive: true });
  for (const [from, to] of Object.entries(EXTRA)) cpSync(from, path.join(stage, to));

  // Windows-Zeilenenden entfernen: sonst landet z. B. "4848\r" aus der .env im Container
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (TEXT.test(name)) {
        const raw = readFileSync(p, 'utf8');
        if (raw.includes('\r\n')) writeFileSync(p, raw.replace(/\r\n/g, '\n'));
      }
    }
  };
  walk(stage);

  // Unter Windows das mitgelieferte bsdtar nehmen: GNU-tar aus Git Bash hält "C:\…" für einen Remote-Host
  const winTar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const tar = process.platform === 'win32' && existsSync(winTar) ? winTar : 'tar';
  const bsd = execFileSync(tar, ['--version']).toString().includes('bsdtar');
  const owner = bsd ? ['--uid', '0', '--gid', '0'] : ['--owner=0', '--group=0'];
  execFileSync(tar, [...owner, '-czf', OUT, '-C', stage, '.'], { stdio: 'inherit' });
  console.log(`${path.basename(OUT)} erstellt (${(statSync(OUT).size / 1048576).toFixed(1)} MB).`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
