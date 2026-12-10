import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createGameApi } from './server/api.mjs';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-game-server',
      configureServer(server) {
        const api = createGameApi();
        server.middlewares.use(api.handle);
        server.httpServer?.once('close', api.close);
      },
    },
  ],
});
