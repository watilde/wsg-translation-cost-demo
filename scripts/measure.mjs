// Measures the network cost of per-view machine translation compared with a page
// that was localized in advance. See README.md for the method and its limits.
//
// Usage:
//   node scripts/measure.mjs [builtin] [lang] [translator] [proxy]   (default: builtin lang translator)
// Environment:
//   RUNS=3          runs per scenario (fresh profile each run)
//   VIEWS=3         page views per run (first view + reloads)
//   PUBLIC_BASE=…   public URL of site/ (needed for the proxy scenario), e.g. https://watilde.github.io/wsg-translation-cost-demo/
//   HEADLESS=1      run Chrome headless
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './lib/server.mjs';
import { launch } from './lib/chrome.mjs';
import { parseNetLog, categorize } from './lib/netlog.mjs';

const root = new URL('..', import.meta.url).pathname;
const RUNS = Number(process.env.RUNS || 3);
const VIEWS = Number(process.env.VIEWS || 3);
const PUBLIC_BASE = process.env.PUBLIC_BASE;
const selected = process.argv.slice(2).length ? process.argv.slice(2) : ['builtin', 'lang', 'translator'];

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const rawDir = join(root, 'results/raw', stamp);
mkdirSync(rawDir, { recursive: true });

const LOCAL = 'http://127.0.0.1:8765/';
const server = await startServer(join(root, 'site'));

const hasJapanese = (s) => /[぀-ヿ一-龯]/.test(s);

async function scrollThrough(page) {
  // Chrome may translate lazily, so bring the whole article into view.
  await page.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, 0);
  });
}

async function waitForTranslation(page, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const translated = await page.evaluate(() => /translated-(ltr|rtl)/.test(document.documentElement.className)).catch(() => false);
    if (translated) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

/** Views one URL several times in a fresh profile and returns per-view network totals. */
async function measureViews({ name, url, siteOrigin, autoTranslate, expectTranslation, run, views: viewCount = VIEWS }) {
  const netlog = join(rawDir, `${name.replace(/\W+/g, '_')}-run${run}.json`);
  const chrome = await launch({ netlog, autoTranslate });
  const views = [];
  try {
    for (let v = 0; v < viewCount; v++) {
      const start = Date.now();
      if (v === 0) await chrome.page.goto(url, { waitUntil: 'load' });
      else await chrome.page.reload({ waitUntil: 'load' });
      await scrollThrough(chrome.page);
      const translated = expectTranslation ? await waitForTranslation(chrome.page) : false;
      await scrollThrough(chrome.page);
      await chrome.page.waitForTimeout(3000); // let remaining translation requests finish
      const h1 = await chrome.page.textContent('h1');
      views.push({ start, end: Date.now(), translated, japaneseHeading: hasJapanese(h1) });
    }
  } finally {
    await chrome.close();
  }
  const requests = parseNetLog(netlog);
  return views.map((view, i) => {
    const inView = requests.filter((r) => r.time >= view.start && r.time < view.end);
    return { scenario: name, run, view: i + 1, translated: view.translated, japaneseHeading: view.japaneseHeading, ...summarize(inView, siteOrigin) };
  });
}

function summarize(requests, siteOrigin) {
  const byCategory = {};
  for (const r of requests) {
    const c = categorize(r.url, siteOrigin);
    byCategory[c] ??= { requests: 0, sent: 0, received: 0 };
    if (!r.network) continue;
    byCategory[c].requests++;
    byCategory[c].sent += r.sent;
    byCategory[c].received += r.received;
  }
  const translationRequests = requests
    .filter((r) => r.network && ['translation', 'translation proxy'].includes(categorize(r.url, siteOrigin)))
    .map((r) => ({ method: r.method, url: r.url.split('?')[0].slice(0, 120), sent: r.sent, received: r.received }));
  return { byCategory, translationRequests };
}

const results = [];

if (selected.includes('builtin')) {
  const scenarios = [
    { name: 'Pre-localized page (ja)', url: LOCAL + 'ja/', expectTranslation: false },
    { name: 'Chrome built-in translation (en → ja)', url: LOCAL + 'en/', expectTranslation: true },
    { name: 'Chrome built-in translation, code marked translate="no"', url: LOCAL + 'en/translate-no.html', expectTranslation: true },
  ];
  for (const s of scenarios) {
    for (let run = 1; run <= RUNS; run++) {
      console.log(`[builtin] ${s.name} run ${run}`);
      results.push(...await measureViews({ ...s, siteOrigin: new URL(LOCAL).origin, autoTranslate: true, run }));
    }
  }
}

if (selected.includes('lang')) {
  const scenarios = [
    { name: 'lang test: English, no lang attribute', url: LOCAL + 'lang-test/en-no-lang.html' },
    { name: 'lang test: Japanese, no lang attribute', url: LOCAL + 'lang-test/ja-no-lang.html' },
    { name: 'lang test: Japanese, declared lang="en"', url: LOCAL + 'lang-test/ja-declared-en.html' },
  ];
  for (const s of scenarios) {
    for (let run = 1; run <= RUNS; run++) {
      console.log(`[lang] ${s.name} run ${run}`);
      results.push(...await measureViews({ ...s, siteOrigin: new URL(LOCAL).origin, autoTranslate: true, expectTranslation: true, run, views: 1 }));
    }
  }
}

if (selected.includes('translator')) {
  for (let run = 1; run <= Math.min(RUNS, 2); run++) {
    console.log(`[translator] Translator API run ${run}`);
    const netlog = join(rawDir, `translator-api-run${run}.json`);
    const start = Date.now();
    const chrome = await launch({ netlog, autoTranslate: false });
    const views = [];
    try {
      for (let v = 0; v < VIEWS; v++) {
        if (v === 0) await chrome.page.goto(LOCAL + 'translator-api/', { waitUntil: 'load' });
        else await chrome.page.reload({ waitUntil: 'load' });
        await chrome.page.click('#translate');
        await chrome.page.waitForFunction(() => window.translatorResult, null, { timeout: 15 * 60 * 1000, polling: 500 });
        views.push(await chrome.page.evaluate(() => window.translatorResult));
      }
    } finally {
      await chrome.close();
    }
    const all = parseNetLog(netlog).filter((r) => r.time >= start);
    const summary = summarize(all, new URL(LOCAL).origin);
    results.push({ scenario: 'Translator API (on-device, en → ja)', run, views, ...summary });
  }
}

if (selected.includes('proxy')) {
  if (!PUBLIC_BASE) throw new Error('Set PUBLIC_BASE to the public URL of site/ to measure the translation proxy.');
  const base = new URL(PUBLIC_BASE);
  const proxyHost = base.hostname.replaceAll('-', '--').replaceAll('.', '-') + '.translate.goog';
  const proxied = new URL(`https://${proxyHost}${base.pathname}en/`);
  proxied.search = '_x_tr_sl=en&_x_tr_tl=ja&_x_tr_hl=ja&_x_tr_pto=wapp';
  const scenarios = [
    { name: 'Pre-localized page (ja), public host', url: new URL('ja/', base).href, expectTranslation: false },
    { name: 'Translation proxy (translate.goog, en → ja)', url: proxied.href, expectTranslation: false },
  ];
  for (const s of scenarios) {
    for (let run = 1; run <= RUNS; run++) {
      console.log(`[proxy] ${s.name} run ${run}`);
      results.push(...await measureViews({ ...s, siteOrigin: base.origin, autoTranslate: false, run }));
    }
  }
}

server.close();
const out = join(root, 'results', `results-${stamp}.json`);
writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), runs: RUNS, views: VIEWS, results }, null, 2) + '\n');
console.log('wrote', out);
