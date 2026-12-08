import { fileURLToPath } from 'node:url';
import { defineComponentConfig } from '@keenmate/web-components-devkit/vite';

// Core is a LIBRARY: the package build is `npm run build` (tsc -p tsconfig.build.json
// → dist/, ESM + .d.ts per module). Vite is used only for the dev server
// (`npm run dev`, kmwc.ports.dev) and the static examples site
// (`npm run build:examples` → dist-examples/). `kmwc.library: false` makes the
// devkit refuse a plain `vite build` (its library mode would empty dist/).

/** `src/`, where the package's own name resolves on the example pages. */
const SOURCE_DIRECTORY = fileURLToPath(new URL('./src', import.meta.url)).replace(/\\/g, '/');

export default defineComponentConfig({
  overrides: {
    // Dev dep-scan only the real pages — not stray HTML in test-results/ etc.
    optimizeDeps: { entries: ['index.html', 'examples-*.html', 'test/*.html'] },
    resolve: {
      // A demo's shown script imports the package by its published name
      // ('@keenmate/web-components-core', '…/positioning') — the code a reader copies —
      // and the page runs it from src/ (no build step, no stale dist/).
      alias: [
        { find: /^@keenmate\/web-components-core$/, replacement: `${SOURCE_DIRECTORY}/index.ts` },
        { find: /^@keenmate\/web-components-core\/([a-z0-9-]+)$/, replacement: `${SOURCE_DIRECTORY}/$1/index.ts` },
      ],
    },
  },
});
