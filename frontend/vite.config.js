import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The backend runs on :3000 (see docs/API.md). Proxying /api through Vite keeps
// everything same-origin, so the aura_session cookie works without CORS.
// In docker-compose.dev.yml, BACKEND_URL points at the backend container instead.
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Allow tunnel/Live Share hostnames for teammates (dev server only).
    allowedHosts: true,
    proxy: { '/api': BACKEND_URL },
    watch: process.env.VITE_USE_POLLING === 'true' ? { usePolling: true, interval: 300 } : undefined,
  },
})
