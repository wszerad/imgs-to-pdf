# imgs-to-pdf

Turn a folder of scanned pages (JPG, PNG, WebP) into one small PDF.
Each image is scaled to an A4 page at the resolution you choose, converted
to grayscale or black & white, compressed, and joined, all on your own machine.

- **CLI**: `npx imgs-to-pdf` (Node.js 22+)
- **Web**: a static page that does everything in the browser. Nothing is uploaded.

Both use the same code: WebAssembly codecs from [jSquash](https://github.com/jamsinclair/jSquash)
(MozJPEG, PNG, WebP, Lanczos resize) and [pdf-lib](https://pdf-lib.js.org/). There are no native dependencies.

## CLI

```sh
npx imgs-to-pdf                       # interactive wizard
npx imgs-to-pdf ./scans               # → scans.pdf with default settings
npx imgs-to-pdf ./scans -o out.pdf -p small
npx imgs-to-pdf a.jpg b.jpg c.png -o letter.pdf --mode color -q 80
```

| Option              | Default        | Description                                                         |
| ------------------- | -------------- | ------------------------------------------------------------------- |
| `-o, --output`      | `<folder>.pdf` | Output file                                                         |
| `-p, --preset`      |                | `small`, `balanced`, `high`, `color` (other flags override it)      |
| `--dpi`             | `150`          | Target resolution on an A4 page. Images are never upscaled.         |
| `-m, --mode`        | `gray`         | `gray`, `color`, or `bw` (1-bit, lossless, smallest for clean text) |
| `-q, --quality`     | `70`           | JPEG quality 1–100                                                  |
| `--page`            | `a4`           | `a4` (landscape for wide images) or `fit` (page = image size)       |
| `--margin`          | `0`            | Margin in mm (A4 only)                                              |
| `--whiten`          | off            | Stretch levels so paper is white. Cleaner and smaller.              |
| `--title`           |                | PDF title metadata                                                  |
| `-r, --recursive`   | off            | Include subfolders                                                  |
| `-j, --jobs`        | cores − 1      | Parallel worker threads                                             |
| `-f, --force`       | off            | Overwrite the output file                                           |
| `-i, --interactive` |                | Run the wizard even when a folder is given                          |

Files in a folder are sorted naturally (`page2` before `page10`). Files given
one by one keep the order you list them in.

### Presets

| Preset     | DPI | Colour        | Quality | Whiten |
| ---------- | --- | ------------- | ------- | ------ |
| `small`    | 150 | black & white | –       | yes    |
| `balanced` | 150 | grayscale     | 70      | no     |
| `high`     | 200 | grayscale     | 80      | no     |
| `color`    | 150 | colour        | 75      | no     |

### As a library

```ts
import { convertFiles } from 'imgs-to-pdf';

await convertFiles(['./scans'], { output: 'scans.pdf', mode: 'gray', dpi: 150 });
```

`imgs-to-pdf/core` has the environment-independent pieces (`convert`,
`processImage`, `buildPdf`, `setWasmLoader`, `createPool`, …).

## Web app

```sh
npm run dev        # dev server (http://localhost:5173)
npm run build:web  # → dist-web/
npm run preview    # serve dist-web with the production CSP headers
```

### Privacy

- Images are processed in Web Workers with WebAssembly. No backend exists.
- `web/public/_headers` sets a strict Content-Security-Policy. `connect-src 'self'`
  means the page can only fetch its own static files, so it cannot send images anywhere.
  `vp preview` applies the same headers, so you can check this locally.
- The codecs are loaded as soon as you add images, so conversion keeps working offline.
- No analytics, no cookies, no storage.

### Deploy to Cloudflare Pages

**Git integration:** connect the repository in the Cloudflare dashboard and set:

- Build command: `npm run build:web`
- Build output directory: `dist-web`

**Direct upload:**

```sh
npm run deploy     # vp build && npx wrangler pages deploy dist-web
```

`_headers` is copied into `dist-web/` and Cloudflare applies it automatically.

## Development

Built with [Vite+](https://viteplus.dev) (`vp`):

```sh
npm install
npm test           # vp test (Vitest)
npm run check      # vp check (format, lint, types)
npm run build      # vp pack (CLI + library → dist/) and vp build (web → dist-web/)
```

```
src/core/   shared code: options, layout, pixels, codecs, PDF, worker pool
src/node/   file discovery, WASM loading from node_modules, worker_threads
src/cli.ts  citty flags + @clack/prompts wizard
web/        static page, Web Worker, _headers
```

## How the size gets small

1. **Resolution.** A 300 DPI scan or a 12 MP phone photo is scaled down to the target DPI
   for A4 (150 DPI = 1240 × 1754 px). That alone removes ~75% of the pixels.
2. **Colour.** Grayscale JPEGs carry one channel instead of three.
   Black & white pages are stored as 1-bit Flate images, which is very compact for text.
3. **Compression.** MozJPEG at quality 70 with optimised Huffman tables. JPEG data goes into
   the PDF as is, without being compressed a second time.
4. **Whiten** (optional) flattens grey paper and noise to pure white, which compresses much better.

## CI and releases

- `.github/workflows/ci.yml` runs on every push and pull request. It checks, tests and builds on
  Linux (Node 22 and 24), Windows and macOS, then packs the npm package and runs it through `npx`.
- `.github/workflows/publish.yml` publishes to npm with provenance when a GitHub release is published:

  ```sh
  npm version patch            # bumps package.json and creates tag v0.1.1
  git push --follow-tags
  gh release create v0.1.1 --generate-notes
  ```

  A release marked as a pre-release is published under the `next` dist-tag.
  You can also start the workflow manually; by default that does a dry run.

**First publish:** add an npm access token as the `NPM_TOKEN` secret of the `npm` environment.
After that, set up [trusted publishing](https://docs.npmjs.com/trusted-publishers) on npmjs.com
(repository `wszerad/imgs-to-pdf`, workflow `publish.yml`, environment `npm`) and delete the token.
