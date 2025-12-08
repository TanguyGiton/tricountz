import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import tailwindcss from '@tailwindcss/vite'

// Firebase emulator URL pour le dev
const FIREBASE_EMULATOR_URL = 'http://127.0.0.1:5002/tricountz/europe-west9'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vueDevTools(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
  },
  server: {
    proxy: {
      // En dev: proxy vers l'émulateur Firebase
      // En prod: les rewrites de Firebase Hosting s'en chargent
      '/api/tricount': {
        target: FIREBASE_EMULATOR_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/tricount/, '/tricountProxy'),
      },
      '/api': {
        target: FIREBASE_EMULATOR_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
