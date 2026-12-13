// Service worker: sends a bug log to the developer's Telegram via the log relay (worker/, Cloudflare Worker).
// The bot token and chat id live only in the Worker's secrets; here is just its address and a key
// that filters out random traffic (visible in the extension, so not a protection).

const LOG_URL = 'https://esh-log.gremkil.workers.dev/';
const LOG_KEY = 'TcG-tv8B5UNzJgDHTxwuhPBc';   // = Worker secret ESH_KEY
const MAX_BYTES = 49 * 1024 * 1024;   // Bot API upload limit is 50 MB

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

async function sendLog({ name, json, caption }) {
  let file = new Blob([json], { type: 'application/json' });
  if (file.size > MAX_BYTES) { file = await gzip(json); name += '.gz'; }
  if (file.size > MAX_BYTES) return { ok: false, error: `log is too big (${(file.size / 1048576).toFixed(1)} MB)` };
  const fd = new FormData();
  fd.append('document', file, name);
  const url = new URL(LOG_URL);
  const text = String(caption || '').slice(0, 1024);
  if (text) url.searchParams.set('caption', text);
  const r = await fetch(url, { method: 'POST', headers: { 'X-ESH-Key': LOG_KEY }, body: fd });
  const j = await r.json().catch(() => null);
  if (!j?.ok) return { ok: false, error: j?.description || `HTTP ${r.status}` };
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'esh-tg-send') {
    sendLog(msg).then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true;
  }
});
