// Translates the article on this page with the on-device Translator API
// and reports how long the model download and the translation take.
const status = document.querySelector('#status');
const button = document.querySelector('#translate');
const log = (msg) => { status.textContent += msg + '\n'; };

window.translatorResult = null;

button.addEventListener('click', async () => {
  button.disabled = true;
  const result = { availability: null, downloadedBytes: null, createMs: null, translateMs: null, segments: 0, characters: 0, error: null };
  try {
    if (!('Translator' in self)) throw new Error('Translator API is not supported in this browser.');
    const options = { sourceLanguage: 'en', targetLanguage: 'ja' };
    result.availability = await Translator.availability(options);
    log(`availability: ${result.availability}`);
    if (result.availability === 'unavailable') throw new Error('en → ja is unavailable on this device.');

    const t0 = performance.now();
    const translator = await Translator.create({
      ...options,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => {
          result.downloadedBytes = e.loaded;
          log(`download progress: ${Math.round(e.loaded * 100)}%`);
        });
      },
    });
    result.createMs = Math.round(performance.now() - t0);
    log(`translator ready in ${result.createMs} ms`);

    const elements = [...document.querySelectorAll('main article :is(h1, h2, p, figcaption)')];
    const t1 = performance.now();
    for (const el of elements) {
      const text = el.textContent;
      result.characters += text.length;
      el.textContent = await translator.translate(text);
      result.segments++;
    }
    result.translateMs = Math.round(performance.now() - t1);
    document.documentElement.lang = 'ja';
    log(`translated ${result.segments} segments (${result.characters} characters) in ${result.translateMs} ms`);
  } catch (e) {
    result.error = String(e.message || e);
    log(`error: ${result.error}`);
  }
  window.translatorResult = result;
});
