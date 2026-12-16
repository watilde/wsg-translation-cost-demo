// Generates the demo pages in site/ from the content fragments in content/.
// Every variant uses the same article so that only the language handling differs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const en = readFileSync(join(root, 'content/en.html'), 'utf8');
const ja = readFileSync(join(root, 'content/ja.html'), 'utf8');

const alternates = `<link rel="alternate" hreflang="en" href="../en/">
  <link rel="alternate" hreflang="ja" href="../ja/">`;

function page({ lang, title, body, head = '' }) {
  const langAttr = lang ? ` lang="${lang}"` : '';
  return `<!DOCTYPE html>
<html${langAttr}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="../assets/style.css">
  ${head}
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

const markNoTranslate = (html) => html.replaceAll('<pre><code>', '<pre translate="no"><code>');

const pages = {
  // Baseline: content localized in advance.
  'ja/index.html': page({ lang: 'ja', title: '静的サイトの画像を軽量化する', body: ja, head: alternates }),
  // Source page that readers machine-translate.
  'en/index.html': page({ lang: 'en', title: 'Reducing image weight on a static site', body: en, head: alternates }),
  // Same source page, with code samples marked translate="no".
  'en/translate-no.html': page({ lang: 'en', title: 'Reducing image weight on a static site', body: markNoTranslate(en) }),
  // Language declaration tests.
  'lang-test/en-no-lang.html': page({ lang: null, title: 'Reducing image weight on a static site', body: en }),
  'lang-test/ja-no-lang.html': page({ lang: null, title: '静的サイトの画像を軽量化する', body: ja }),
  'lang-test/ja-declared-en.html': page({ lang: 'en', title: '静的サイトの画像を軽量化する', body: ja }),
  // On-device translation with the Translator API.
  'translator-api/index.html': page({
    lang: 'en',
    title: 'Translator API demo',
    head: '<script type="module" src="../assets/translator-demo.js"></script>',
    body: `<p><button id="translate" type="button">Translate this page on this device (en → ja)</button></p>
<pre id="status" translate="no" aria-live="polite"></pre>
<article>
${en}
</article>`,
  }),
};

for (const [path, html] of Object.entries(pages)) {
  const out = join(root, 'site', path);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log('wrote', path);
}
