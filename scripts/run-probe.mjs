// Bundle a TS probe with esbuild and run it (Vite-style extensionless imports).
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const src = process.argv[2];
if (!src) { console.error('usage: node scripts/run-probe.mjs <probe.ts>'); process.exit(1); }
mkdirSync('.tmp-probe', { recursive: true });
const out = resolve('.tmp-probe/probe.mjs');
await build({ entryPoints: [src], bundle: true, outfile: out, platform: 'node', format: 'esm', target: 'node20', logLevel: 'error', sourcemap: false });
await import(pathToFileURL(out).href);
