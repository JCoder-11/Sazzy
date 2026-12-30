import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: '/',
        name: 'SAZY Oil & Gas',
        short_name: 'SAZY',
        description: 'Record sales, shifts and stock at your station.',
        lang: 'en-NG',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Files kept on the phone so SAZY opens without internet.
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,webp}'],
        // Backend requests must always go to the server.
        navigateFallbackDenylist: [/^\/api/],
      },
    }),
  ],
});