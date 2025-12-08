import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import tailwindcss from '@tailwindcss/vite'

// URL des Firebase Functions (emulator en dev, production en prod)
const FIREBASE_FUNCTIONS_URL = process.env.NODE_ENV === 'production'
  ? 'https://europe-west9-YOUR_PROJECT_ID.cloudfunctions.net' // À remplacer après déploiement
  : 'http://127.0.0.1:5002/tricountz/europe-west9' // Firebase emulator (Paris)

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
      // Proxy pour les requêtes tricount API (vers tricountProxy)
      '/api/tricount': {
        target: FIREBASE_FUNCTIONS_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/tricount/, '/tricountProxy'),
      },
      // Autres requêtes API vers les Cloud Functions
      '/api': {
        target: FIREBASE_FUNCTIONS_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
