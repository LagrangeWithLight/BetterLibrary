#!/usr/bin/env node
// Extract Shanghai Ocean University library's official database catalog
// from the chaoxing wisweb public JSON API into catalog.json.
// Usage: node tools/extract-catalog.mjs
// Requires Node >= 18 (native fetch). Zero dependencies.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const API_URL =
  'https://wisdom.chaoxing.com/center/doorElecresource/list.action' +
  '?wfwfid=135775&pageno=1&pagesize=1000&sort=initialasc&pageType=1';

const TIMEOUT_MS = 15000;

/** Map one raw API record to the compact catalog schema. Recurses into childrenList. */
export function mapEntry(raw) {
  const entry = {
    id: raw.id,
    name: String(raw.name ?? '').trim(),
    pinyin: String(raw.pinyin ?? '').trim(),
    url: String(raw.openUrl ?? '').trim(),
    carsiUrl: String(raw.carsiUrl ?? '').trim(),
    lang: raw.choren === '1' ? 'en' : 'zh',
    types: String(raw.showDatatype ?? ''),
    classify: String(raw.showClassify ?? ''),
    flag: String(raw.flagname ?? ''),
    summary: String(raw.summary ?? '').trim(),
  };
  const children = (raw.childrenList ?? [])
    .map(mapEntry)
    .filter((c) => c.name);
  if (children.length) entry.children = children;
  return entry;
}

async function main() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch(API_URL, {
      signal: ctrl.signal,
      headers: { accept: 'application/json, text/plain, */*' },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!resp.ok) throw new Error(`API returned HTTP ${resp.status}`);
  const body = await resp.json();
  const datas = Array.isArray(body?.datas) ? body.datas : null;
  if (!datas) throw new Error('API response has no datas[] array');

  const catalog = datas.map(mapEntry).filter((e) => e.name);
  const out = join(ROOT, 'catalog.json');
  writeFileSync(out, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${catalog.length} entries to ${out}`);
  const cnki = catalog.find((e) => e.name === '中国知网');
  if (cnki) {
    console.log(`verify 中国知网: url="${cnki.url}" carsiUrl="${cnki.carsiUrl}"`);
  } else {
    console.warn('verify: 中国知网 entry not found!');
  }
}

main().catch((err) => {
  console.error(`extract-catalog failed: ${err.message}`);
  process.exit(1);
});