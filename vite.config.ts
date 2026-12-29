import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

/** alphaTab draws on the main thread here, so its worker files are dead weight. */
const dropUnusedWorkers: Plugin = {
  name: 'drop-unused-workers',
  generateBundle(_, bundle) {
    for (const f of Object.keys(bundle)) if (/alphaTab\.(worker|worklet)/.test(f)) delete bundle[f];
  },
};

/** Lists the app's own files in the service worker. The music is saved as it is played, or all at once from Settings. */
const offline: Plugin = {
  name: 'offline',
  apply: 'build',
  closeBundle() {
    const files = (readdirSync('dist', { recursive: true, withFileTypes: true }))
      .filter((f) => f.isFile() && (/piano$/.test(f.parentPath) || !/\.(txt|otf|woff|mp3)$|sw\.js$|^feed\.json$/.test(f.name)))
      .map((f) => relative('dist', join(f.parentPath, f.name)).replaceAll('\\', '/'))
      .sort();
    const hash = createHash('sha256');
    for (const f of files) hash.update(f).update(readFileSync(join('dist', f)));
    const sw = readFileSync('src/sw.js', 'utf8')
      .replace('__VERSION__', hash.digest('hex').slice(0, 12))
      .replace('__FILES__', JSON.stringify(files));
    writeFileSync('dist/sw.js', sw);
  },
};

export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 2000, rollupOptions: { input: ['index.html', 'classic.html'] } },
  plugins: [dropUnusedWorkers, offline],
});
