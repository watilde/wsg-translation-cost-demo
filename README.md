# wsg-translation-cost-demo

A small experiment that measures the network cost of machine-translating a web page on every view, compared with serving a page that was localized in advance. It is intended as supporting data for a comment on [w3c/sustainableweb-wsg#431](https://github.com/w3c/sustainableweb-wsg/issues/431).

This is a personal experiment and is not affiliated with the W3C or the Sustainable Web Interest Group.

- Demo pages: https://watilde.github.io/wsg-translation-cost-demo/
- Latest results: [results/summary.md](results/summary.md)

## Question

When content is not available in a language that a reader needs, the reader can machine-translate it in the browser. That work is repeated for every reader and every page view. How much network traffic does this add compared with a page that was translated once and served to everyone?

## Method

The same article is served as:

| Page | Purpose |
|---|---|
| [`ja/`](https://watilde.github.io/wsg-translation-cost-demo/ja/) | Baseline: the article localized into Japanese in advance |
| [`en/`](https://watilde.github.io/wsg-translation-cost-demo/en/) | The English source page that readers machine-translate |
| [`en/translate-no.html`](https://watilde.github.io/wsg-translation-cost-demo/en/translate-no.html) | The same page with code samples marked `translate="no"` |
| [`lang-test/`](https://watilde.github.io/wsg-translation-cost-demo/lang-test/en-no-lang.html) | Pages with missing or wrong `lang` declarations |
| [`translator-api/`](https://watilde.github.io/wsg-translation-cost-demo/translator-api/) | On-device translation with the Translator API |

`scripts/measure.mjs` launches [Chrome for Testing](https://developer.chrome.com/blog/chrome-for-testing) with a fresh profile, a Japanese UI, and “always translate English into Japanese” enabled. It records every request with Chrome's [NetLog](https://www.chromium.org/developers/design-documents/network-stack/netlog/), which also covers requests made by the browser itself. Each run views the page once and then reloads it, so that one-time costs (cached translation scripts) can be separated from per-view costs.

Scenarios:

- `builtin`: Chrome's built-in page translation, compared with the pre-localized page.
- `proxy`: The page read through the Google Translate website proxy (`*.translate.goog`), compared with the pre-localized page on the same public host.
- `lang`: Whether missing or wrong `lang` declarations trigger translation.
- `translator`: On-device translation with the [Translator API](https://developer.chrome.com/docs/ai/translator-api).

## Running

```sh
npm install
npm run setup      # downloads Chrome for Testing into .browsers/
npm run build      # generates site/ from content/
npm run measure -- builtin lang                      # local server
PUBLIC_BASE=https://watilde.github.io/wsg-translation-cost-demo/ npm run measure -- proxy
npm run report     # writes results/summary.md
```

`RUNS` (default 3) and `VIEWS` (default 3) control the number of fresh-profile runs and page views per run. Please keep them small: the scenarios send real requests to Google's translation services.

Tested on Linux (WSL2) with Chrome for Testing 159.

## Findings

Measured on 2026-12-16. See [results/summary.md](results/summary.md) for the full table. All values are medians of 2–3 fresh-profile runs.

**Chrome built-in translation repeats work on every view.** After the first view, each reload of the translated page sent about 4.9 KB and received about 2.3 KB to and from the translation service. That is about three times the transfer of the page itself on reload (about 2.0–2.5 KB). The first view also downloaded about 119 KB of translation scripts, which the browser cache can reuse. The pre-localized page needed no translation traffic at all.

**The translation proxy refetches much more.** Reading the page through `*.translate.goog` transferred about 530 KB on the first view and about 184 KB on each reload. The pre-localized page on the same public host transferred about 8.3 KB on the first view and about 2.5 KB on reload. The proxy's interface (about 95 KB) was fetched again on every view, and the page itself was served through the proxy instead of from the origin and the browser cache.

**Wrong `lang` declarations can trigger pointless translation.** A Japanese page declared as `lang="en"` was “translated” from Japanese into Japanese in 3 of 3 runs. This sent about 4 KB of text and downloaded about 118 KB of translation scripts. Pages without a `lang` attribute were not translated, because Chrome could not identify their language. Note that in this environment Chrome's language detection model was not available, so Chrome relied on the declared language. With the model available, Chrome may correct a wrong declaration.

**`translate="no"` on code samples made no difference to traffic.** Chrome's built-in translation already skipped `<pre>` and `<code>` content, so marking it `translate="no"` did not change the bytes sent. `translate="no"` is still useful for correctness (for example product names), but this experiment found no traffic benefit for code.

**On-device translation could not be fully measured.** With the Translator API, Chrome downloaded a component of about 9.2 MB before translation stalled in this environment (Chrome for Testing on WSL2). On-device translation avoids per-view network traffic once the model is installed, but moves the cost to a one-time model download and to inference on every reader's device.

## Limitations

- One article, one language pair (English → Japanese), one browser. Other pages, languages and browsers will differ.
- Byte counts are HTTP body bytes as transferred. Headers, TLS, and QUIC overhead are not included, so real totals are somewhat higher.
- Network bytes are only part of the cost. The energy used by translation servers or by on-device inference is not measured here.
- Chrome for Testing is not identical to Chrome. In particular, the language detection model was not available, which affects the `lang` scenario.
- The translation services are undocumented and may change at any time.
