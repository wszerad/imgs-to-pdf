#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import * as p from '@clack/prompts';
import { defineCommand, runMain } from 'citty';
import pkg from '../package.json' with { type: 'json' };
import { formatBytes } from './core/format.ts';
import {
  DEFAULT_OPTIONS,
  PRESETS,
  PRESET_LABELS,
  resolveOptions,
  type ColorMode,
  type ConvertOptions,
  type PageMode,
  type PresetName,
} from './core/options.ts';
import { findImages } from './node/files.ts';
import { convertFiles, defaultConcurrency } from './node/index.ts';

interface RunPlan {
  inputs: string[];
  output: string;
  options: ConvertOptions;
  recursive: boolean;
  concurrency: number;
}

const num = (v: unknown, name: string): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${name} must be a number (got "${String(v)}")`);
  return n;
};

function defaultOutput(inputs: string[]): string {
  const first = resolve(inputs[0] ?? '.');
  const isDir = existsSync(first) && statSync(first).isDirectory();
  const base = isDir ? basename(first) : basename(first).replace(/\.[^.]+$/, '');
  return `${base || 'output'}.pdf`;
}

/** The same run as a one-liner, so the wizard can teach the flags. */
function toCommand(plan: RunPlan): string {
  const q = (s: string) => (/[\s"'&|<>()^]/.test(s) ? `"${s}"` : s);
  const o = plan.options;
  const parts = ['npx imgs-to-pdf', ...plan.inputs.map(q), '-o', q(plan.output)];
  if (o.dpi !== DEFAULT_OPTIONS.dpi) parts.push('--dpi', String(o.dpi));
  if (o.mode !== DEFAULT_OPTIONS.mode) parts.push('--mode', o.mode);
  if (o.quality !== DEFAULT_OPTIONS.quality && o.mode !== 'bw')
    parts.push('--quality', String(o.quality));
  if (o.page !== DEFAULT_OPTIONS.page) parts.push('--page', o.page);
  if (o.margin !== DEFAULT_OPTIONS.margin) parts.push('--margin', String(o.margin));
  if (o.whiten) parts.push('--whiten');
  if (o.title) parts.push('--title', q(o.title));
  if (plan.recursive) parts.push('-r');
  return parts.join(' ');
}

function bail<T>(v: T): Exclude<T, symbol> {
  if (p.isCancel(v)) {
    p.cancel('Cancelled.');
    process.exit(130);
  }
  return v as Exclude<T, symbol>;
}

async function wizard(base: Partial<RunPlan>): Promise<RunPlan> {
  p.intro(` imgs-to-pdf ${pkg.version} `);

  const folder = bail(
    await p.path({
      message: 'Folder with the images',
      root: process.cwd(),
      directory: true,
      initialValue: base.inputs?.[0] ?? process.cwd(),
      validate: (v) => (v && existsSync(v) ? undefined : 'Folder not found'),
    }),
  );

  const recursive = bail(
    await p.confirm({ message: 'Include subfolders?', initialValue: base.recursive ?? false }),
  );

  const found = await findImages([folder], { recursive });
  if (found.sources.length === 0) {
    p.cancel('No JPG, PNG or WebP images in that folder.');
    process.exit(1);
  }
  const names = found.sources.map((s) => s.name);
  const preview =
    names.length <= 6 ? names.join(', ') : `${names.slice(0, 3).join(', ')} … ${names.at(-1)}`;
  p.note(
    `${found.sources.length} images, ${formatBytes(found.totalBytes)}\n${preview}` +
      (found.skipped.length ? `\nSkipped ${found.skipped.length} other file(s)` : ''),
    'Found',
  );

  const preset = bail(
    await p.select<PresetName | 'custom'>({
      message: 'Quality preset',
      initialValue: 'balanced',
      options: [
        ...(Object.keys(PRESETS) as PresetName[]).map((k) => ({
          value: k,
          label: PRESET_LABELS[k],
        })),
        { value: 'custom', label: 'Custom…' },
      ],
    }),
  );

  let opts: Partial<ConvertOptions> = { ...base.options };
  if (preset === 'custom') {
    const mode = bail(
      await p.select<ColorMode>({
        message: 'Colour',
        initialValue: 'gray',
        options: [
          { value: 'gray', label: 'Grayscale', hint: 'best for text' },
          { value: 'bw', label: 'Black & white', hint: 'smallest, clean text only' },
          { value: 'color', label: 'Colour' },
        ],
      }),
    );
    const dpi = bail(
      await p.select<number>({
        message: 'Resolution',
        initialValue: 150,
        options: [
          { value: 100, label: '100 DPI', hint: 'small, large print only' },
          { value: 150, label: '150 DPI', hint: 'normal text' },
          { value: 200, label: '200 DPI', hint: 'small print' },
          { value: 300, label: '300 DPI', hint: 'archive' },
        ],
      }),
    );
    let quality = DEFAULT_OPTIONS.quality;
    if (mode !== 'bw') {
      const q = bail(
        await p.text({
          message: 'JPEG quality (1–100)',
          initialValue: '70',
          validate: (v) => {
            const n = Number(v);
            return Number.isInteger(n) && n >= 1 && n <= 100 ? undefined : 'Enter 1–100';
          },
        }),
      );
      quality = Number(q);
    }
    const page = bail(
      await p.select<PageMode>({
        message: 'Page size',
        initialValue: 'a4',
        options: [
          { value: 'a4', label: 'A4', hint: 'landscape pages for wide images' },
          { value: 'fit', label: 'Same as image' },
        ],
      }),
    );
    const whiten = bail(
      await p.confirm({
        message: 'Whiten background? (cleaner look, smaller file)',
        initialValue: false,
      }),
    );
    opts = { ...opts, mode, dpi, quality, page, whiten };
  } else {
    opts = { ...opts, ...PRESETS[preset] };
  }

  let output = bail(
    await p.text({
      message: 'Save PDF as',
      initialValue: base.output ?? defaultOutput([folder]),
      validate: (v) => (v && v.trim() ? undefined : 'Enter a file name'),
    }),
  ).trim();
  if (!output.toLowerCase().endsWith('.pdf')) output += '.pdf';
  if (existsSync(output)) {
    const ok = bail(
      await p.confirm({ message: `${output} exists. Overwrite?`, initialValue: false }),
    );
    if (!ok) {
      p.cancel('Nothing written.');
      process.exit(1);
    }
  }

  return {
    inputs: [folder],
    output,
    options: resolveOptions(opts),
    recursive,
    concurrency: base.concurrency ?? defaultConcurrency(),
  };
}

async function execute(plan: RunPlan, interactive: boolean): Promise<void> {
  const fancy = interactive || process.stdout.isTTY;
  const started = performance.now();
  const bar = fancy ? p.progress({ style: 'heavy', max: 1 }) : undefined;
  let total = 0;

  const res = await convertFiles(plan.inputs, {
    ...plan.options,
    output: plan.output,
    recursive: plan.recursive,
    concurrency: plan.concurrency,
    onProgress: ({ done, total: t, name }) => {
      if (!bar) return console.log(`[${done}/${t}] ${name}`);
      if (total === 0) {
        total = t;
        bar.start(`Processing ${t} images`);
      }
      bar.advance(1 / t, `${done}/${t} ${name}`);
    },
  }).catch((e: unknown) => {
    bar?.error('Failed');
    throw e;
  });

  const secs = ((performance.now() - started) / 1000).toFixed(1);
  const ratio = res.inputBytes ? Math.round((1 - res.outputBytes / res.inputBytes) * 100) : 0;
  const summary = `${res.pages} pages · ${formatBytes(res.inputBytes)} → ${formatBytes(
    res.outputBytes,
  )} (${ratio >= 0 ? '−' : '+'}${Math.abs(ratio)}%) · ${secs}s`;
  bar?.stop(`Saved ${plan.output}`);
  if (res.skipped.length) {
    const msg = `Skipped ${res.skipped.length} unsupported file(s): ${res.skipped.map((f) => basename(f)).join(', ')}`;
    if (fancy) p.log.warn(msg);
    else console.warn(msg);
  }
  if (fancy) {
    p.log.success(summary);
    if (interactive) p.outro(`Next time, skip the questions:\n   ${toCommand(plan)}`);
  } else {
    console.log(`Saved ${plan.output}: ${summary}`);
  }
}

const main = defineCommand({
  meta: {
    name: 'imgs-to-pdf',
    version: pkg.version,
    description:
      'Join images (JPG, PNG, WebP) into one optimised PDF. Everything runs locally.\n' +
      'Run without arguments for an interactive wizard.',
  },
  args: {
    input: {
      type: 'positional',
      required: false,
      description: 'Folder(s) or image files, in order',
    },
    output: { type: 'string', alias: 'o', description: 'Output PDF (default: <folder>.pdf)' },
    preset: {
      type: 'enum',
      alias: 'p',
      options: Object.keys(PRESETS),
      description: 'small | balanced | high | color (flags below override it)',
    },
    dpi: { type: 'string', description: `Target resolution (default ${DEFAULT_OPTIONS.dpi})` },
    mode: {
      type: 'enum',
      alias: 'm',
      options: ['gray', 'color', 'bw'],
      description: 'gray (default) | color | bw (1-bit black & white)',
    },
    quality: {
      type: 'string',
      alias: 'q',
      description: `JPEG quality 1–100 (default ${DEFAULT_OPTIONS.quality})`,
    },
    page: { type: 'enum', options: ['a4', 'fit'], description: 'a4 (default) | fit (image size)' },
    margin: { type: 'string', description: 'Margin in mm, A4 only (default 0)' },
    whiten: { type: 'boolean', description: 'Make paper white / ink dark before compressing' },
    title: { type: 'string', description: 'PDF title' },
    recursive: { type: 'boolean', alias: 'r', description: 'Include subfolders' },
    jobs: {
      type: 'string',
      alias: 'j',
      description: `Parallel workers (default ${defaultConcurrency()})`,
    },
    force: { type: 'boolean', alias: 'f', description: 'Overwrite the output file' },
    interactive: { type: 'boolean', alias: 'i', description: 'Ask questions (wizard)' },
  },
  async run({ args }) {
    const inputs = args._.length ? args._.map(String) : [];
    const options: Partial<ConvertOptions> = {
      ...(args.preset ? PRESETS[args.preset as PresetName] : {}),
    };
    const set = <K extends keyof ConvertOptions>(k: K, v: ConvertOptions[K] | undefined) => {
      if (v !== undefined) options[k] = v;
    };
    set('dpi', num(args.dpi, 'dpi'));
    set('quality', num(args.quality, 'quality'));
    set('margin', num(args.margin, 'margin'));
    set('mode', args.mode as ColorMode | undefined);
    set('page', args.page as PageMode | undefined);
    set('title', args.title);
    if (args.whiten !== undefined) set('whiten', args.whiten);
    const jobs = num(args.jobs, 'jobs');

    const interactive = args.interactive || (inputs.length === 0 && !!process.stdin.isTTY);
    if (inputs.length === 0 && !interactive) {
      throw new Error('No input given. Pass a folder, or run in a terminal for the wizard.');
    }

    const plan: RunPlan = interactive
      ? await wizard({
          inputs: inputs.length ? inputs : undefined,
          output: args.output,
          options: options as ConvertOptions,
          recursive: args.recursive,
          concurrency: jobs,
        })
      : {
          inputs,
          output: args.output ?? defaultOutput(inputs),
          options: resolveOptions(options),
          recursive: args.recursive ?? false,
          concurrency: jobs ?? defaultConcurrency(),
        };

    if (!interactive && existsSync(plan.output) && !args.force) {
      throw new Error(`${plan.output} already exists (use --force to overwrite)`);
    }
    await execute(plan, interactive);
  },
});

// Show plain messages for expected errors; stack traces only with DEBUG set.
const original = main.run!;
main.run = async (ctx) => {
  try {
    await original(ctx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`\x1b[31mError:\x1b[0m ${msg}`);
    if (process.env.DEBUG && e instanceof Error) console.error(e.stack);
    process.exit(1);
  }
};

void runMain(main);
