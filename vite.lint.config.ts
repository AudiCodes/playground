import {defineConfig} from 'vite';

// One self-contained file for plain node: ari-plot's own dist imports lack .js extensions, so node cannot load it unbundled.
export default defineConfig({
  build: {ssr: 'src/plotlint.ts', outDir: '../lint', emptyOutDir: true, sourcemap: false, rolldownOptions: {output: {entryFileNames: 'plotlint.mjs'}}},
  ssr: {noExternal: true},
});
