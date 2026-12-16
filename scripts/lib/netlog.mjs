// Parses a Chrome NetLog file into one record per URL request.
import { readFileSync } from 'node:fs';

export function parseNetLog(file) {
  let raw = readFileSync(file, 'utf8').trim();
  // A NetLog that was not closed cleanly lacks its closing brackets.
  if (!raw.endsWith('}')) raw = raw.replace(/,\s*$/, '') + ']}';
  const log = JSON.parse(raw);
  const type = Object.fromEntries(Object.entries(log.constants.logEventTypes).map(([k, v]) => [v, k]));
  const offset = Number(log.constants.timeTickOffset);

  const bySource = new Map();
  for (const e of log.events) {
    if (!bySource.has(e.source.id)) bySource.set(e.source.id, []);
    bySource.get(e.source.id).push(e);
  }

  const requests = [];
  for (const events of bySource.values()) {
    const start = events.find((e) => type[e.type] === 'URL_REQUEST_START_JOB');
    if (!start) continue;
    const r = {
      url: start.params.url,
      method: start.params.method,
      time: offset + Number(start.time), // epoch milliseconds
      sent: 0, // request body bytes
      received: 0, // response body bytes as transferred (before decompression)
      decoded: 0, // response body bytes after decompression
      network: false, // whether a request was sent over the network (not a cache hit)
    };
    let raw = 0;
    for (const e of events) {
      const name = type[e.type];
      if (name === 'UPLOAD_DATA_STREAM_INIT' && e.params) r.sent += e.params.total_size || 0;
      else if (name === 'URL_REQUEST_JOB_BYTES_READ' && e.params) raw += e.params.byte_count;
      else if (name === 'URL_REQUEST_JOB_FILTERED_BYTES_READ' && e.params) r.decoded += e.params.byte_count;
      else if (/^HTTP_TRANSACTION_(HTTP2_|QUIC_)?SEND_REQUEST_HEADERS$/.test(name)) r.network = true;
    }
    // Without a content encoding Chrome logs only the filtered count.
    r.received = raw || r.decoded;
    if (!r.network) r.received = 0;
    requests.push(r);
  }
  return requests.sort((a, b) => a.time - b.time);
}

// Groups a request into a category for reporting.
export function categorize(url, siteOrigin) {
  const u = new URL(url);
  if (u.origin === siteOrigin) return 'site';
  if (u.hostname.endsWith('.translate.goog')) return 'translation proxy';
  if (u.hostname.includes('translate') || (u.hostname === 'www.gstatic.com' && u.pathname.includes('translate'))) return 'translation';
  if (/(^|\.)gvt1\.com$|^dl\.google\.com$/.test(u.hostname) && !u.pathname.includes('/dict/')) return 'component download';
  return 'background';
}
