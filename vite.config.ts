import { defineConfig } from 'vite';

// Relative paths let the built game run from any folder.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1200 } });
