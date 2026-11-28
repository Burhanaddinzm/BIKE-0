import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.BIKE0_API ?? 'http://localhost:3000';

export default defineConfig({
  base: '/app/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/v1': api, '/health': api, '/docs': api },
  },
});
