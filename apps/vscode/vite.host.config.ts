import { builtinModules } from 'node:module';
import { defineConfig } from 'vite';

// The part that runs inside the editor's own process: plain Node, no interface.
export default defineConfig({
  build: {
    target: 'node20',
    outDir: 'dist',
    emptyOutDir: false,
    minify: false,
    lib: { entry: 'src/extension.ts', formats: ['cjs'], fileName: () => 'extension.cjs' },
    rollupOptions: {
      external: ['vscode', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
    },
  },
});
