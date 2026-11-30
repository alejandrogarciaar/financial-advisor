import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo (`npm run dev`, puerto 5173) las llamadas a /api van al backend FastAPI (8502).
// En producción FastAPI sirve `dist/` directamente, mismo origen.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: { host: true, proxy: { '/api': 'http://localhost:8502' } },
})
