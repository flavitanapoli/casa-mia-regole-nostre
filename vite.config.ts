import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script', // file esterno: compatibile con la Content Security Policy
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Accordia — Casa mia, regole nostre',
        short_name: 'Accordia',
        description: 'Scadenze, spesa e accordi di famiglia, condivisi tra genitori e ragazzi.',
        lang: 'it',
        start_url: '/',
        display: 'standalone',
        background_color: '#fff8f0',
        theme_color: '#fff8f0',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['push-sw.js'],
        // I dati di famiglia NON vengono messi in cache dal service worker: solo l'app.
        runtimeCaching: [],
      },
    }),
  ],
})
