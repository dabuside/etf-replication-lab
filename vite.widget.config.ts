import { defineConfig } from 'vite';

/**
 * Builds the remote micro-frontend Web Component bundle (`dist/widget.js`)
 * alongside the standalone single-file `dist/index.html` and `dist/dataset.trimmed.json`.
 *
 * Code splitting stays enabled so Web Awesome components are dynamically loaded
 * only when the host page has not already registered that `wa-*` custom element.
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
  },
});
