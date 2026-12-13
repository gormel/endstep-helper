// Cloudflare Worker: receives a Better Endstep bug log and forwards it to the developer's Telegram chat.
// The bot token and chat id live only in Worker secrets (wrangler secret put TG_TOKEN / TG_CHAT_ID / ESH_KEY).
//
// Request: POST /?caption=<text>, header X-ESH-Key: <ESH_KEY>, multipart/form-data with one field "document".
// Response: Telegram's JSON as is ({ok, description?, ...}).
//
// The body is not parsed: it is streamed straight to sendDocument, chat_id and caption go in the query string.
// That keeps CPU time near zero (the Free plan limit is 10 ms per request).

const MAX_BYTES = 50 * 1024 * 1024;   // Bot API upload limit

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});
const fail = (status, description) => json(status, { ok: false, description });

export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return fail(405, 'POST only');
    if (!env.TG_TOKEN || !env.TG_CHAT_ID) return fail(500, 'worker is not configured');
    if (env.ESH_KEY && req.headers.get('x-esh-key') !== env.ESH_KEY) return fail(403, 'bad key');

    const type = req.headers.get('content-type') || '';
    if (!type.startsWith('multipart/form-data')) return fail(415, 'multipart/form-data expected');
    const len = Number(req.headers.get('content-length'));
    if (!len) return fail(411, 'content-length required');
    if (len > MAX_BYTES) return fail(413, `log is too big (${(len / 1048576).toFixed(1)} MB)`);

    const url = new URL(`https://api.telegram.org/bot${env.TG_TOKEN}/sendDocument`);
    url.searchParams.set('chat_id', env.TG_CHAT_ID);
    const caption = (new URL(req.url).searchParams.get('caption') || '').slice(0, 1024);
    if (caption) url.searchParams.set('caption', caption);

    // FixedLengthStream keeps Content-Length on the outgoing request (Telegram wants it, not chunked).
    const { readable, writable } = new FixedLengthStream(len);
    req.body.pipeTo(writable).catch(() => {});
    let r;
    try {
      r = await fetch(url, { method: 'POST', headers: { 'content-type': type }, body: readable });
    } catch (e) {
      return fail(502, `telegram unreachable: ${e?.message || e}`);
    }
    const body = await r.json().catch(() => null);
    return json(body ? r.status : 502, body || { ok: false, description: `telegram HTTP ${r.status}` });
  },
};
