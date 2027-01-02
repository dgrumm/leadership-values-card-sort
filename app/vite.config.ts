import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// The built page is served by the Worker in party/ on one origin with the API and the
// socket, so there is no dev proxy here. `SAMPLES_ONLY=1` builds just the look samples with
// relative paths, for opening as a standalone page.
const samplesOnly = process.env['SAMPLES_ONLY'] === '1';

/**
 * The release name (N12): one id per build, baked into the page and written next to it as
 * build.txt, which the Worker reads, so the page and the server it ships with always agree.
 * BUILD_ID can set it; otherwise the time of the build and a random suffix.
 */
const buildId = process.env['BUILD_ID'] ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function writeBuildId(): Plugin {
  return {
    name: 'write-build-id',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build.txt', source: `${buildId}\n` });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), writeBuildId()],
  define: { __APP_BUILD__: JSON.stringify(buildId) },
  base: samplesOnly ? './' : '/',
  build: {
    outDir: samplesOnly ? 'dist-samples' : 'dist',
    rollupOptions: { input: samplesOnly ? { samples: 'samples.html' } : { main: 'index.html', samples: 'samples.html' } },
  },
});
