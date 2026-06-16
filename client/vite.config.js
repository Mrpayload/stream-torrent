import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        // Explicit WebSocket proxying. Without this, Vite 6's default
        // for HTTP targets doesn't always forward the Upgrade header
        // correctly, and ws://localhost:5173/api/stream-ws connections
        // never reach the backend's WebSocketServer.
        ws: true,
      }
    }
  }
});
