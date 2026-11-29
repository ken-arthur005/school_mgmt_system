/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    // Must come before react(): builds src/routeTree.gen.ts and splits each screen into its own file.
    tanstackRouter({ target: 'react', autoCodeSplitting: true, quoteStyle: 'single' }),
    react(),
    tailwindcss(),
    // The installable app. The service worker keeps the app itself (HTML, scripts, styles, icons)
    // so it opens without internet. It never stores API answers: school data lives in the
    // device's own database (src/lib/sync), and only for the signed-in person.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['brand/*.png', 'brand/favicon.ico'],
      manifest: {
        name: 'Beverly Hills Academy',
        short_name: 'BHA Staff',
        description: 'The staff app of Beverly Hills Academy.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f1f5f3',
        theme_color: '#f1f5f3',
        // Made by `pnpm icons` from the school crest.
        icons: [
          { src: '/brand/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: '/brand/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/brand/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/brand/maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,ico,svg}'],
        // Every route is the same single page.
        navigateFallback: '/index.html',
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    env: {
      VITE_API_URL: 'http://api.test',
      VITE_SUPABASE_URL: 'http://supabase.test',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
    },
  },
});
