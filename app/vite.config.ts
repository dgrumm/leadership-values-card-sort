import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The built page is served by the Worker in party/ on one origin with the API and the
// socket, so there is no dev proxy here. `SAMPLES_ONLY=1` builds just the look samples with
// relative paths, for opening as a standalone page.
const samplesOnly = process.env['SAMPLES_ONLY'] === '1';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: samplesOnly ? './' : '/',
  build: {
    outDir: samplesOnly ? 'dist-samples' : 'dist',
    rollupOptions: { input: samplesOnly ? { samples: 'samples.html' } : { main: 'index.html', samples: 'samples.html' } },
  },
});
