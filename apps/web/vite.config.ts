import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const BUILD_TIME = new Date().toISOString();
const BUILD_ID = process.env.VITE_BUILD_ID || `so2-${Date.now().toString(36)}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __NETSPECTRE_VERSION__: JSON.stringify('2.1.0'),
    __NETSPECTRE_BUILD_ID__: JSON.stringify(BUILD_ID),
    __NETSPECTRE_BUILD_TIME__: JSON.stringify(BUILD_TIME),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8083',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom', 'zustand', '@tanstack/react-query'],
          three: ['three', '@react-three/fiber', '@react-three/drei'],
          graph: ['graphology', 'sigma'],
          charts: ['echarts'],
          map: ['maplibre-gl'],
        },
      },
    },
  },
});
