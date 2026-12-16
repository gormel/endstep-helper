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

// New version check (task 18): the latest GitHub Release against the installed version.
// The answer is cached in chrome.storage.local (eshUpdate) for 6 hours; unauthenticated GitHub API allows 60 requests an hour.
const RELEASES_API = 'https://api.github.com/repos/gormel/endstep-helper/releases/latest';
const UPDATE_TTL = 6 * 3600 * 1000;
const RETRY_AFTER = 30 * 60 * 1000;

const verParts = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
function isNewer(a, b) {
  const x = verParts(a), y = verParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

async function checkUpdate(force) {
  const current = chrome.runtime.getManifest().version;
  const { eshUpdate: cached } = await chrome.storage.local.get('eshUpdate');
  let info = cached || {};
  if (force || !cached || Date.now() - cached.checkedAt > UPDATE_TTL) {
    try {
      const r = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const zip = (j.assets || []).find((a) => /\.zip$/i.test(a.name));
      info = {
        checkedAt: Date.now(),
        latest: String(j.tag_name || '').replace(/^v/i, ''),
        page: j.html_url || null,
        zip: zip?.browser_download_url || null,
      };
    } catch (e) {
      // Keep the old answer, try again in 30 minutes.
      info = { ...info, checkedAt: Date.now() - UPDATE_TTL + RETRY_AFTER, error: String(e?.message || e) };
    }
    await chrome.storage.local.set({ eshUpdate: info });
  }
  return { current, latest: info.latest || null, page: info.page || null, zip: info.zip || null,
    available: !!info.latest && isNewer(info.latest, current) };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'esh-update-check') {
    checkUpdate(!!msg.force).then(reply, (e) => reply({ error: String(e?.message || e) }));
    return true;
  }
  if (msg?.type === 'esh-tg-send') {
    sendLog(msg).then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true;
  }
});
