import { defineConfig } from 'tsup';

// Bundle the server into one file. The shared package is TypeScript source, so it is
// bundled in; real npm dependencies stay external and are loaded from node_modules.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: ['@catan/shared'],
});
