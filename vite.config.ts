import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { collectBuildInfo } from './scripts/build-info.mjs';
const buildInfo = collectBuildInfo();

export default defineConfig({
  define: {
    'globalThis.__IRONFORGE_BUILD_INFO__': JSON.stringify(buildInfo),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Workout MVP',
        short_name: 'Workout',
        description: 'Offline-first workout tracker (templates, inline sets, CSV export).',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' }
        ]
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api(?:\/|$)/,
          /^\/mapmyfitness\/callback(?:\/|$)/,
        ],
        runtimeCaching: [
          {
            urlPattern: /^https?:\/\/[^/]+\/(?:api(?:\/|$)|mapmyfitness\/callback(?:\/|$))/,
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            urlPattern: /^https?:\/\/[^/]+\/(?:api(?:\/|$)|mapmyfitness\/callback(?:\/|$))/,
            handler: 'NetworkOnly',
            method: 'POST',
          },
        ]
      }
    })
  ],
  server: { port: 5173 }
});
