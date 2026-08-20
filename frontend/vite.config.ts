import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Bind all interfaces so the container-based dev setup is reachable.
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
