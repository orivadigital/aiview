import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The interface, as one script and one stylesheet the editor panel loads.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'es2023',
    outDir: 'dist/webview',
    cssCodeSplit: false,
    rollupOptions: {
      input: 'src/webview/main.tsx',
      output: {
        entryFileNames: 'webview.js',
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith('.css')) ? 'webview.css' : '[name][extname]',
      },
    },
  },
});
