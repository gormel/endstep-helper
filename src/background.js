// Service worker: sends a bug log to the player's Telegram bot (Bot API sendDocument).
// The bot token and chat id are set on the options page (src/options.html) and kept in chrome.storage.local
// under "eshTelegram"; they are never in the code, because the repository is public.
const API = 'https://api.telegram.org/bot';
const MAX_BYTES = 49 * 1024 * 1024;   // Bot API upload limit is 50 MB

async function settings() {
  const { eshTelegram = {} } = await chrome.storage.local.get('eshTelegram');
  return eshTelegram;
}

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}

async function sendLog({ name, json, caption }) {
  const { token, chatId } = await settings();
  if (!token || !chatId) {
    chrome.runtime.openOptionsPage();
    return { ok: false, error: 'Telegram is not set up: fill in the options tab' };
  }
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
  if (msg?.type === 'esh-open-options') chrome.runtime.openOptionsPage();
});
