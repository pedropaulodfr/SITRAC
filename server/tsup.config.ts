import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

const shared = fileURLToPath(new URL('../shared', import.meta.url));

export default defineConfig({
  entry: { 'server/main': 'server/src/main.ts' },
  outDir: 'dist',
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: false,
  sourcemap: true,
  // as dependências ficam em node_modules (instaladas na imagem); só o código do projeto é empacotado
  skipNodeModulesBundle: true,
  esbuildOptions(options) {
    options.alias = { '@shared': shared };
  },
});
