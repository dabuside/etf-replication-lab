import { defineConfig } from 'vite';

/**
 * Builds the remote micro-frontend Web Component bundle (`dist/widget.js`)
 * alongside the standalone single-file `dist/index.html` and `dist/dataset.trimmed.json`.
 */
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'web/widget.ts',
      formats: ['es'],
      fileName: () => 'widget.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
