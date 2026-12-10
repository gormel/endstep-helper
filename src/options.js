// Options page: Telegram bot token and chat id for "Send to Telegram" in the Helper panel.
const $ = (id) => document.getElementById(id);
const API = 'https://api.telegram.org/bot';

function status(text, ok) {
  $('status').textContent = text;
  $('status').className = ok ? 'ok' : 'err';
}

async function call(method, params) {
  const token = $('token').value.trim();
  if (!token) throw new Error('enter the bot token first');
  const r = await fetch(`${API}${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {})
  });
  const j = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(j?.description || `HTTP ${r.status}`);
  return j.result;
}

async function load() {
  const { eshTelegram = {} } = await chrome.storage.local.get('eshTelegram');
  $('token').value = eshTelegram.token || '';
  $('chat').value = eshTelegram.chatId || '';
}

async function save() {
  const eshTelegram = { token: $('token').value.trim(), chatId: $('chat').value.trim() };
  await chrome.storage.local.set({ eshTelegram });
  return eshTelegram;
}

$('find').onclick = async () => {
  try {
    const me = await call('getMe');
    const ups = await call('getUpdates', { limit: 100 });
    const chats = ups.map((u) => (u.message || u.edited_message || u.channel_post || u.my_chat_member)?.chat).filter(Boolean);
    const chat = chats[chats.length - 1];
    if (!chat) { status(`Bot @${me.username} has no messages yet: open it in Telegram, press Start, then try again.`); return; }
    $('chat').value = chat.id;
    status(`Found chat ${chat.id} (${chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username}) for @${me.username}. Press Save.`, true);
  } catch (e) { status('Error: ' + e.message); }
};

$('save').onclick = async () => {
  const s = await save();
  status(s.token && s.chatId ? 'Saved.' : 'Saved, but the token or chat id is empty.', !!(s.token && s.chatId));
};

$('test').onclick = async () => {
  try {
    const s = await save();
    if (!s.chatId) throw new Error('enter the chat id');
    await call('sendMessage', { chat_id: s.chatId, text: 'Endstep Helper: test message. Logs will come here.' });
    status('Test message sent and settings saved.', true);
  } catch (e) { status('Error: ' + e.message); }
};

load();
