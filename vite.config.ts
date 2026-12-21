import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
// GitHub Pages serves the app from /<repo>/ ; override with BASE=/ for other hosts.
const base = process.env.BASE || '/pauza-english/'

const shortcut = (name: string, short_name: string, hash: string, icon: string) => ({
  name,
  short_name,
  url: `./#${hash}`,
  icons: [{ src: `icons/${icon}.png`, sizes: '192x192', type: 'image/png' }],
})

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        id: base,
        name: 'Pauza — English in breaks',
        short_name: 'Pauza',
        description: 'English for IT and interviews in short breaks: speak, listen, read.',
        lang: 'uk',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b1220',
        theme_color: '#0b1220',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          shortcut('Можу говорити', 'Говорю', '/session/speak', 'sc-speak'),
          shortcut('Без голосу (бачу і чую)', 'Без голосу', '/session/seehear', 'sc-seehear'),
          shortcut('Тихо (тільки дивлюсь)', 'Тихо', '/session/see', 'sc-see'),
          shortcut('Тільки слухаю', 'Слухаю', '/listen', 'sc-hear'),
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        globIgnores: ['audio/**'],
        cleanupOutdatedCaches: true,
        // take control of the page on the first visit, and activate updates without waiting for all tabs to close
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/audio/') && url.pathname.endsWith('.m4a'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pauza-audio',
              expiration: { maxEntries: 20000 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/audio/index.json'),
            handler: 'NetworkFirst',
            options: { cacheName: 'pauza-audio-index', networkTimeoutSeconds: 4 },
          },
        ],
      },
    }),
  ],
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
})
