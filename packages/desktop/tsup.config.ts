import { defineConfig } from 'tsup';

// Proceso principal y preload en CommonJS (el preload con sandbox no admite ESM). Se empaqueta
// todo menos Electron, así el instalador no necesita node_modules.
export default defineConfig({
  entry: { main: 'src/main/index.ts', preload: 'src/preload/index.ts' },
  format: ['cjs'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  outExtension: () => ({ js: '.cjs' }),
  clean: true,
  sourcemap: true,
  external: ['electron'],
  noExternal: [/^(?!electron$).*/],
});
