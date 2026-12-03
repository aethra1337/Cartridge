import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  // Spotify rejects `localhost` redirect URIs; local dev runs on the loopback
  // IP over plain HTTP: http://127.0.0.1:5173
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Keep heavy vendors out of the initial bundle: charts, 3D
        // backgrounds and animation libs only load with their views.
        manualChunks(id) {
          if (id.includes('node_modules/recharts')) return 'charts'
          if (id.includes('node_modules/three') || id.includes('node_modules/ogl')) return 'three'
          if (id.includes('node_modules/gsap') || id.includes('node_modules/@gsap')) return 'motion'
          return undefined
        },
      },
    },
  },
})
