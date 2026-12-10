// Service worker: sends a bug log to the developer's Telegram bot (Bot API sendDocument).
// The bot token and chat id are built in, encrypted, in src/tg-secret.js (made by tools/tg-secret.js).
try { importScripts('tg-secret.js'); } catch { /* no secret built in */ }

const API = 'https://api.telegram.org/bot';
const MAX_BYTES = 49 * 1024 * 1024;   // Bot API upload limit is 50 MB

let cached = null;
async function settings() {
  const s = self.ESH_TG_SECRET;
  if (!s) return {};
  if (!cached) {
    const bytes = (x) => Uint8Array.from(atob(x), (ch) => ch.charCodeAt(0));
    cached = (async () => {
      const key = await crypto.subtle.importKey('raw', bytes([...s.k].reverse().join('')), 'AES-GCM', false, ['decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(s.iv) }, key, bytes(s.d));
      return JSON.parse(new TextDecoder().decode(plain));
    })();
  }
  return cached;
}

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

async function sendLog({ name, json, caption }) {
  const { token, chatId } = await settings();
  if (!token || !chatId) return { ok: false, error: 'no bot built in (node tools/tg-secret.js)' };
  let file = new Blob([json], { type: 'application/json' });
  if (file.size > MAX_BYTES) { file = await gzip(json); name += '.gz'; }
  if (file.size > MAX_BYTES) return { ok: false, error: `log is too big (${(file.size / 1048576).toFixed(1)} MB)` };
  const fd = new FormData();
  fd.append('chat_id', chatId);
  fd.append('caption', String(caption || '').slice(0, 1024));
  fd.append('document', file, name);
  const r = await fetch(`${API}${token}/sendDocument`, { method: 'POST', body: fd });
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
