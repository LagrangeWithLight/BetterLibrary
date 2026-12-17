#!/usr/bin/env node
// Build BetterLibrary.user.js from src template + catalog.json + additions.json.
// Usage: node tools/build.mjs
// Zero dependencies. Node >= 18.

import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const src = readFileSync(join(ROOT, 'src', 'betterlibrary.user.js'), 'utf8');
const catalog = JSON.parse(readFileSync(join(ROOT, 'catalog.json'), 'utf8'));
const additions = JSON.parse(readFileSync(join(ROOT, 'additions.json'), 'utf8'));

// Snapshot date = catalog.json mtime (ISO date), shown when live refresh fails.
const catalogPath = join(ROOT, 'catalog.json');
const snapshotDate = new Date(statSync(catalogPath).mtimeMs)
  .toISOString()
  .slice(0, 10);

const CATALOG_MARKER = '/* __DATA_CATALOG__ */';
const ADDITIONS_MARKER = '/* __DATA_ADDITIONS__ */';

if (!src.includes(CATALOG_MARKER) || !src.includes(ADDITIONS_MARKER)) {
  console.error('build failed: data markers missing in src/betterlibrary.user.js');
  process.exit(1);
}

// Serialize with `</script`-safe escaping (script is userscript context, but be safe).
function ser(value) {
  return JSON.stringify(value).replace(/<\//g, '<\\/');
}

const out = src
  .replace(CATALOG_MARKER, `const CATALOG = ${ser(catalog)};`)
  .replace(ADDITIONS_MARKER,
    `const ADDITIONS = ${ser(additions.additions)};\nconst SNAPSHOT_DATE = ${ser(snapshotDate)};`);

const outPath = join(ROOT, 'BetterLibrary.user.js');
writeFileSync(outPath, out, 'utf8');
console.log(`Built ${outPath} (catalog=${catalog.length}, additions=${additions.additions.length}, snapshot=${snapshotDate})`);