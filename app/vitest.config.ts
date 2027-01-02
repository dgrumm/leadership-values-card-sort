import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // The page's release name in tests; the stand-in server names another to test N12.
  define: { __APP_BUILD__: JSON.stringify('test') },
  test: {
    name: 'app',
    environment: 'jsdom',
  },
});
