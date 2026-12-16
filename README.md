# wsg-translation-cost-demo

When a language that many readers need is missing, each reader machine-translates the page on every view. This experiment measures that repeated cost against a page localized once in advance. It supports a comment on [w3c/sustainableweb-wsg#431](https://github.com/w3c/sustainableweb-wsg/issues/431).

This is a personal experiment and is not affiliated with the W3C or the Sustainable Web Interest Group.

AI was used to help write the measurement scripts, the demo article and translation, and this README.

## Results

One article, English → Japanese, Chrome. Transfer per later page view (median of 2–3 runs):

| | Transfer per view |
|---|---|
| Page localized in advance | about 2.5 KB |
| Chrome built-in translation | page + about 7 KB of translation traffic (5 KB sent, 2 KB received) |
| Translation proxy (`*.translate.goog`) | about 184 KB |

The numbers per view are small, but they grow with every view, while localizing is a one-time cost. Full table: [results/summary.md](results/summary.md).

Other observations:

- A Japanese page wrongly declared as `lang="en"` was translated from Japanese into Japanese (in an environment where Chrome's language detection model was not available).
- Marking code samples `translate="no"` made no difference: Chrome already skips `<pre>` and `<code>`.
- On-device translation (Translator API) could not be measured fully; it downloaded about 9.2 MB before stalling.

## Method

[Chrome for Testing](https://developer.chrome.com/blog/chrome-for-testing) runs with a fresh profile, a Japanese UI, and “always translate English into Japanese” enabled. Every request, including those made by the browser itself, is recorded with [NetLog](https://www.chromium.org/developers/design-documents/network-stack/netlog/). Each run views the page once and then reloads it, to separate one-time costs from per-view costs. Demo pages: https://watilde.github.io/wsg-translation-cost-demo/

```sh
npm install
npm run setup     # downloads Chrome for Testing
npm run measure -- builtin lang
PUBLIC_BASE=https://watilde.github.io/wsg-translation-cost-demo/ npm run measure -- proxy
npm run report    # writes results/summary.md
```

Keep `RUNS` and `VIEWS` small: the scenarios send real requests to Google's translation services.

## Limitations

- One page, one language pair, one browser (Chrome for Testing 159 on Linux).
- Body bytes only; headers and TLS overhead are not included.
- Network transfer only; server and on-device energy use are not measured.
