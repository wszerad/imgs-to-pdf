import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite-plus';

/** Headers from web/public/_headers (Cloudflare), reused by `vp preview` so the CSP is tested locally. */
function cloudflareHeaders(): Record<string, string> {
  const text = readFileSync(new URL('./web/public/_headers', import.meta.url), 'utf8');
  const headers: Record<string, string> = {};
  let inRoot = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      inRoot = line.trim() === '/*';
      continue;
    }
    const m = /^\s+([\w-]+):\s*(.+)$/.exec(line);
    if (inRoot && m) headers[m[1]!] = m[2]!;
  }
  return headers;
}

export default defineConfig({
  // Static web app (vp dev / vp build)
  root: 'web',
  base: './',
  build: {
    outDir: '../dist-web',
    emptyOutDir: true,
    target: 'es2022',
  },
  preview: {
    headers: cloudflareHeaders(),
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    // jSquash ships WASM next to its JS; keep it out of pre-bundling.
    exclude: ['@jsquash/jpeg', '@jsquash/png', '@jsquash/webp', '@jsquash/resize'],
  },

  // Library + CLI for npm (vp pack → tsdown)
  pack: {
    entry: {
      index: 'src/node/index.ts',
      core: 'src/core/index.ts',
      cli: 'src/cli.ts',
      worker: 'src/node/worker.ts',
    },
    format: ['esm'],
    platform: 'node',
    target: 'node22',
    dts: true,
    clean: true,
    fixedExtension: false,
  },

  test: {
    root: '.',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    testTimeout: 120_000,
    // beforeAll generates large fixture images; slow CI runners need more than the 10 s default.
    hookTimeout: 120_000,
  },

  lint: {
    ignorePatterns: ['dist/**', 'dist-web/**'],
  },

  fmt: {
    singleQuote: true,
    ignorePatterns: ['dist/**', 'dist-web/**'],
  },
});
