import { defineConfig } from 'vite';
export default defineConfig({ base: './', build: { target: 'chrome138' }, esbuild: { jsx: 'automatic' } });
