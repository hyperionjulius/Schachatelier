// Packt alles, was der Server zum Bauen braucht, in selfchess.tar.gz
// (gleiches Vorgehen wie bei klangraum: scp auf die VM, entpacken, docker compose up -d --build)
import { execFileSync } from 'node:child_process';
const files = ['Dockerfile', 'docker-compose.yml', '.dockerignore', 'docker', 'package.json', 'package-lock.json', 'index.html', 'vite.config.ts', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', 'src', 'public'];
execFileSync('tar', ['-czf', 'selfchess.tar.gz', ...files], { stdio: 'inherit' });
console.log('selfchess.tar.gz erstellt.');
