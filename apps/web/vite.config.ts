import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// In sviluppo /api viene inoltrato al backend: stessa origine => cookie sameSite=lax funzionano.
// In produzione la stessa cosa la fa la rewrite di Vercel (vercel.json).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': { target: 'http://localhost:4000', changeOrigin: false } },
  },
})
