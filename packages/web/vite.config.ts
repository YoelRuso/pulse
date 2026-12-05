import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // El navegador nunca habla con LocalStack: todo pasa por el backend (principio 5).
    proxy: { '/api': 'http://127.0.0.1:4700' },
  },
});
