import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In dev, Vite serves the client on 5173 and forwards Socket.IO to the game server on 3000,
// so the browser always talks to one origin (works from other devices on the LAN too).
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/socket.io': { target: 'http://localhost:3000', ws: true },
      '/healthz': 'http://localhost:3000',
    },
  },
});
