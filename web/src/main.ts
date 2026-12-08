import type { ImageSource } from '../../src/core/convert.ts';
import { formatBytes } from '../../src/core/format.ts';
import {
  DEFAULT_OPTIONS,
  PRESETS,
  type ConvertOptions,
  type PresetName,
  type Rotation,
} from '../../src/core/options.ts';
import { createPool, type Pool, type PoolResponse } from '../../src/core/pool.ts';
import { SUPPORTED_EXTENSIONS, naturalCompare } from '../../src/core/sort.ts';

interface Item {
  id: number;
  file: File;
  path: string;
  rotation: Rotation;
  thumb: string;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  dropzone: $('dropzone'),
  fileInput: $<HTMLInputElement>('file-input'),
  folderInput: $<HTMLInputElement>('folder-input'),
  pages: $<HTMLOListElement>('pages'),
  listBar: $('list-bar'),
  listHint: $('list-hint'),
  listSummary: $('list-summary'),
  form: $<HTMLFormElement>('options'),
  advanced: $<HTMLDetailsElement>('advanced'),
  convert: $<HTMLButtonElement>('convert'),
  progress: $('progress'),
  progressBar: $<HTMLProgressElement>('progress-bar'),
  progressText: $('progress-text'),
  result: $('result'),
  resultText: $('result-text'),
  download: $<HTMLAnchorElement>('download'),
  openPdf: $<HTMLAnchorElement>('open-pdf'),
  error: $('error'),
  cliCmd: $('cli-cmd'),
};

let items: Item[] = [];
let nextId = 1;
let busy = false;
let abort: AbortController | undefined;
let pdfUrl: string | undefined;

// ---------- worker pool ----------

const poolSize = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
let pool: Pool | undefined;

function getPool(): Pool {
  pool ??= createPool(() => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.postMessage('warmup');
    return {
      post: (msg, transfer) => w.postMessage(msg, transfer),
      onMessage: (cb) =>
        w.addEventListener('message', (e: MessageEvent<PoolResponse>) => cb(e.data)),
      onError: (cb) => w.addEventListener('error', (e) => cb(e.error ?? new Error(e.message))),
      terminate: () => w.terminate(),
    };
  }, poolSize);
  return pool;
}

// ---------- adding files ----------

const isImage = (name: string) =>
  (SUPPORTED_EXTENSIONS as readonly string[]).some((ext) => name.toLowerCase().endsWith(ext));

function addFiles(files: Array<{ file: File; path: string }>): void {
  const images = files.filter((f) => isImage(f.file.name));
  const skipped = files.length - images.length;
  images.sort((a, b) => naturalCompare(a.path, b.path));
  for (const { file, path } of images) {
    items.push({ id: nextId++, file, path, rotation: 0, thumb: URL.createObjectURL(file) });
  }
  if (!els.form.filename.value || els.form.filename.value === 'scans.pdf') {
    const folder = images[0]?.path.includes('/') ? images[0].path.split('/')[0] : undefined;
    if (folder) els.form.filename.value = `${folder}.pdf`;
  }
  showError(skipped ? `Skipped ${skipped} file(s) that aren't JPG, PNG or WebP.` : '');
  clearResult();
  render();
  if (items.length) getPool(); // start workers + load codecs in the background
}

async function readEntry(entry: FileSystemEntry, out: Array<{ file: File; path: string }>) {
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) =>
      (entry as FileSystemFileEntry).file(res, rej),
    );
    out.push({ file, path: entry.fullPath.replace(/^\//, '') });
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns results in batches until it returns an empty list.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) =>
        reader.readEntries(res, rej),
      );
      if (!batch.length) break;
      for (const e of batch) {
        if (!e.name.startsWith('.')) await readEntry(e, out);
      }
    }
  }
}

els.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.dropzone.classList.add('over');
});
els.dropzone.addEventListener('dragleave', () => els.dropzone.classList.remove('over'));
els.dropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  els.dropzone.classList.remove('over');
  if (busy || !e.dataTransfer) return;
  const entries = [...e.dataTransfer.items]
    .map((i) => i.webkitGetAsEntry?.())
    .filter((x): x is FileSystemEntry => !!x);
  if (entries.length) {
    const out: Array<{ file: File; path: string }> = [];
    for (const entry of entries) await readEntry(entry, out);
    addFiles(out);
  } else {
    addFiles([...e.dataTransfer.files].map((file) => ({ file, path: file.name })));
  }
});

// Clicking anywhere on the drop zone (except the buttons) opens the file picker.
els.dropzone.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button')) e.preventDefault();
});
$('pick-files').addEventListener('click', () => els.fileInput.click());
$('pick-folder').addEventListener('click', () => els.folderInput.click());
$('add-more').addEventListener('click', () => els.fileInput.click());
for (const input of [els.fileInput, els.folderInput]) {
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])].map((file) => ({
      file,
      path: file.webkitRelativePath || file.name,
    }));
    input.value = '';
    addFiles(files);
  });
}

$('sort-name').addEventListener('click', () => {
  items.sort((a, b) => naturalCompare(a.path, b.path));
  render();
});
$('clear-all').addEventListener('click', () => {
  for (const it of items) URL.revokeObjectURL(it.thumb);
  items = [];
  clearResult();
  render();
});

// ---------- page list ----------

function render(): void {
  const has = items.length > 0;
  els.listBar.hidden = !has;
  els.listHint.hidden = items.length < 2;
  els.dropzone.classList.toggle('compact', has);
  els.convert.disabled = !has || busy;
  const total = items.reduce((s, it) => s + it.file.size, 0);
  els.listSummary.textContent = `${items.length} page${items.length === 1 ? '' : 's'} · ${formatBytes(total)}`;

  els.pages.replaceChildren(
    ...items.map((it, i) => {
      const li = document.createElement('li');
      li.className = 'page';
      li.draggable = !busy;
      li.dataset.id = String(it.id);

      const fig = document.createElement('div');
      fig.className = 'thumb';
      const img = document.createElement('img');
      img.src = it.thumb;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.style.transform = `rotate(${it.rotation}deg)`;
      fig.append(img);

      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = String(i + 1);

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = it.file.name;
      name.title = it.path;

      const tools = document.createElement('span');
      tools.className = 'tools';
      tools.append(
        toolButton('⟲', 'Rotate left', () => rotateItem(it, 270)),
        toolButton('⟳', 'Rotate right', () => rotateItem(it, 90)),
        toolButton('✕', 'Remove', () => removeItem(it)),
      );

      li.append(fig, num, name, tools);
      return li;
    }),
  );
  updateCli();
}

function toolButton(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.title = title;
  b.setAttribute('aria-label', title);
  b.disabled = busy;
  b.addEventListener('click', onClick);
  return b;
}

function rotateItem(it: Item, by: 90 | 270): void {
  it.rotation = ((it.rotation + by) % 360) as Rotation;
  clearResult();
  render();
}

function removeItem(it: Item): void {
  URL.revokeObjectURL(it.thumb);
  items = items.filter((x) => x !== it);
  clearResult();
  render();
}

// Drag to reorder
let dragId: number | undefined;
els.pages.addEventListener('dragstart', (e) => {
  const li = (e.target as HTMLElement).closest<HTMLElement>('.page');
  if (!li) return;
  dragId = Number(li.dataset.id);
  li.classList.add('dragging');
  e.dataTransfer?.setData('text/plain', li.dataset.id!);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
});
els.pages.addEventListener('dragover', (e) => {
  if (dragId === undefined) return;
  e.preventDefault();
  const over = (e.target as HTMLElement).closest<HTMLElement>('.page');
  const dragging = els.pages.querySelector<HTMLElement>('.dragging');
  if (!over || !dragging || over === dragging) return;
  const r = over.getBoundingClientRect();
  const after = e.clientX > r.left + r.width / 2;
  over.parentElement!.insertBefore(dragging, after ? over.nextSibling : over);
});
els.pages.addEventListener('drop', (e) => {
  if (dragId !== undefined) e.preventDefault();
});
els.pages.addEventListener('dragend', () => {
  if (dragId === undefined) return;
  const order = [...els.pages.children].map((li) => Number((li as HTMLElement).dataset.id));
  items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  dragId = undefined;
  clearResult();
  render();
});

// ---------- options ----------

function readOptions(): ConvertOptions {
  const f = els.form.elements as unknown as Record<string, HTMLInputElement>;
  return {
    mode: f.mode!.value as ConvertOptions['mode'],
    dpi: Number(f.dpi!.value),
    quality: Number(f.quality!.value),
    page: f.page!.value as ConvertOptions['page'],
    margin: Number(f.margin!.value),
    whiten: f.whiten!.checked,
  };
}

function applyPreset(name: PresetName): void {
  const p = { ...DEFAULT_OPTIONS, ...PRESETS[name] };
  const f = els.form.elements as unknown as Record<string, HTMLInputElement>;
  f.mode!.value = p.mode;
  f.dpi!.value = String(p.dpi);
  f.quality!.value = String(p.quality);
  f.whiten!.checked = p.whiten;
}

function syncOutputs(): void {
  const o = readOptions();
  $('dpi-out').textContent = `${o.dpi} DPI`;
  $('quality-out').textContent = String(o.quality);
  $('margin-out').textContent = `${o.margin} mm`;
  $('quality-field').hidden = o.mode === 'bw';
  $('margin-field').hidden = o.page !== 'a4';
  updateCli();
}

function updateCli(): void {
  const o = readOptions();
  const name = (els.form.filename.value as string) || 'scans.pdf';
  const q = (s: string) => (/[\s"'&|<>()^]/.test(s) ? `"${s}"` : s);
  const folder = items[0]?.path.includes('/') ? items[0].path.split('/')[0]! : 'scans';
  const parts = ['npx imgs-to-pdf', q(`./${folder}`), '-o', q(name)];
  if (o.dpi !== DEFAULT_OPTIONS.dpi) parts.push('--dpi', String(o.dpi));
  if (o.mode !== DEFAULT_OPTIONS.mode) parts.push('--mode', o.mode);
  if (o.mode !== 'bw' && o.quality !== DEFAULT_OPTIONS.quality) parts.push('-q', String(o.quality));
  if (o.page !== DEFAULT_OPTIONS.page) parts.push('--page', o.page);
  if (o.page === 'a4' && o.margin) parts.push('--margin', String(o.margin));
  if (o.whiten) parts.push('--whiten');
  els.cliCmd.textContent = parts.join(' ');
}

els.form.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'preset') {
    if (t.value === 'custom') els.advanced.open = true;
    else applyPreset(t.value as PresetName);
  } else if (t.name !== 'filename') {
    // Any manual change means "custom".
    const custom = els.form.querySelector<HTMLInputElement>('input[name=preset][value=custom]');
    if (custom) custom.checked = true;
  }
  clearResult();
  syncOutputs();
});
els.form.addEventListener('input', syncOutputs);

// ---------- convert ----------

function showError(msg: string): void {
  els.error.textContent = msg;
  els.error.hidden = !msg;
}

function clearResult(): void {
  els.result.hidden = true;
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = undefined;
}

function setBusy(b: boolean): void {
  busy = b;
  els.progress.hidden = !b;
  for (const el of els.form.querySelectorAll<HTMLInputElement>('input, select')) el.disabled = b;
  render();
}

els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy || !items.length) return;
  showError('');
  clearResult();
  const opts = readOptions();
  let filename = ((els.form.filename.value as string) || 'scans.pdf').trim();
  if (!filename.toLowerCase().endsWith('.pdf')) filename += '.pdf';

  abort = new AbortController();
  setBusy(true);
  els.progressBar.value = 0;
  els.progressText.textContent = `Preparing ${items.length} pages…`;
  const started = performance.now();

  const sources: ImageSource[] = items.map((it) => ({
    name: it.file.name,
    rotation: it.rotation,
    read: async () => new Uint8Array(await it.file.arrayBuffer()),
  }));

  try {
    const p = getPool();
    // pdf-lib is only needed now; keep it out of the first page load.
    const { convert } = await import('../../src/core/convert.ts');
    const res = await convert(
      sources,
      { ...opts, title: filename.replace(/\.pdf$/i, '') },
      {
        processor: p.processor,
        concurrency: p.size,
        signal: abort.signal,
        onProgress: ({ done, total }) => {
          els.progressBar.value = done / total;
          els.progressText.textContent = `${done} / ${total} pages`;
        },
      },
    );
    const blob = new Blob([res.pdf as BlobPart], { type: 'application/pdf' });
    pdfUrl = URL.createObjectURL(blob);
    els.download.href = pdfUrl;
    els.download.download = filename;
    els.openPdf.href = pdfUrl;
    const saved = Math.round((1 - res.outputBytes / res.inputBytes) * 100);
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    els.resultText.textContent =
      `${res.pages} pages · ${formatBytes(res.inputBytes)} → ${formatBytes(res.outputBytes)}` +
      (saved > 0 ? ` (${saved}% smaller)` : '') +
      ` · ${secs}s`;
    els.result.hidden = false;
  } catch (err) {
    if (abort.signal.aborted) {
      showError('Cancelled.');
    } else {
      showError(err instanceof Error ? err.message : String(err));
    }
    // A cancelled or failed run may leave workers mid-task; start fresh next time.
    pool?.close();
    pool = undefined;
  } finally {
    setBusy(false);
  }
});

$('cancel').addEventListener('click', () => abort?.abort());

syncOutputs();
render();
