// Launches Chrome for Testing with a fresh profile and a NetLog, then connects Playwright over CDP.
// Chrome is launched directly (not through Playwright) because Playwright's default switches
// disable the Translate feature and component updates, which are what we want to measure.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('../..', import.meta.url).pathname;

export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = join(root, '.browsers/chrome');
  const dir = existsSync(base) && readdirSync(base).find((d) => d.startsWith('linux-'));
  if (!dir) throw new Error('Chrome for Testing not found. Run `npm run setup` or set CHROME.');
  return join(base, dir, 'chrome-linux64/chrome');
}

let port = 9333;

/**
 * @param {object} o
 * @param {string} o.netlog   path to write the NetLog to
 * @param {boolean} o.autoTranslate  always translate English pages into Japanese
 * @param {string[]} [o.args] extra Chrome switches
 */
export async function launch({ netlog, autoTranslate, args = [] }) {
  const profile = mkdtempSync(join(tmpdir(), 'translate-cost-'));
  mkdirSync(join(profile, 'Default'));
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({
    intl: { accept_languages: 'ja' },
    translate: { enabled: autoTranslate },
    translate_allowlists: autoTranslate ? { en: 'ja' } : {},
    browser: { enable_spellchecking: false },
    spellcheck: { dictionaries: [], use_spelling_service: false },
  }));

  const debugPort = port++;
  const proc = spawn(findChrome(), [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${debugPort}`,
    `--log-net-log=${netlog}`,
    '--net-log-capture-mode=Default',
    '--no-first-run',
    '--no-default-browser-check',
    '--lang=ja',
    '--accept-lang=ja',
    '--window-size=1280,900',
    ...(process.env.HEADLESS ? ['--headless=new'] : []),
    ...args,
    'about:blank',
  ], {
    stdio: 'ignore',
    // On Linux, Chrome takes its UI language (and so the translation target) from the environment.
    env: { ...process.env, LANGUAGE: 'ja', LANG: 'ja_JP.UTF-8' },
  });

  let browser;
  for (let i = 0; i < 50 && !browser; i++) {
    await new Promise((r) => setTimeout(r, 200));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`).catch(() => undefined);
  }
  if (!browser) throw new Error('Could not connect to Chrome.');
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.newPage();

  async function close() {
    const cdp = await browser.newBrowserCDPSession();
    const exited = new Promise((r) => proc.once('exit', r));
    await cdp.send('Browser.close').catch(() => {});
    await Promise.race([exited, new Promise((r) => setTimeout(r, 10000))]);
    proc.kill('SIGKILL');
    rmSync(profile, { recursive: true, force: true });
  }
  return { browser, page, close };
}
