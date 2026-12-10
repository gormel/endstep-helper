# Endstep Helper

Chrome extension (Manifest V3) for [endstep.cc](https://endstep.cc): interface improvements and an in-game helper panel.

## Install

1. Open `chrome://extensions` and turn on Developer mode.
2. Click "Load unpacked" and choose this folder.
3. Open a game on endstep.cc. Alt+H shows or hides the panel.

After pulling changes, press the reload button on the extension's card in `chrome://extensions`, then reload the endstep.cc tab.

## Bug log

The extension records each match so a bug can be replayed step by step:
every game message sent and received (sign-in tickets and tokens are cut out), the decision panel's text and buttons each time they change,
and the player's keys and clicks on the game screen (nothing typed into chat). The last 5 matches are kept and survive a page reload.

- When the decision panel disagrees with the server (for example, the pass button is shown while the server is not waiting on you),
  the moment is logged automatically and the panel shows "⚠ N logged".
- **Alt+M** (or **Mark**) flags the current moment by hand, with a full snapshot.
- **Alt+L** (or **Save log**) saves the current match as `endstep-log-<match>-<time>.json`.
- **Alt+T** (or **Send to Telegram**) sends the current match's log as a file to your own Telegram bot.
  Set it up once with the ⚙ button next to it (or the extension's Options): create a bot with @BotFather, paste its token,
  press Start in the bot, then *Find chat id* and *Save*. The token is kept only in this browser. Logs over 49 MB are sent gzipped.
- `node tools/log-timeline.js <file.json> [--all] [--from s] [--to s]` prints the log as a timeline with the rebuilt game state.

## Structure

- `src/hook.js` runs in the page before the site's code and forwards game WebSocket messages.
- `src/state.js` rebuilds the game state from `GAME_STATE` / `GAME_DELTA` / `GAME_EVENT`.
- `src/recorder.js` keeps the bug log, checks the panel against the server and exports the log.
- `src/panel.js`, `src/panel.css` draw the helper panel.
- `src/background.js` sends logs to Telegram; `src/options.html`, `src/options.js` hold the bot token and chat id.
- `tools/log-timeline.js` prints a saved log as a timeline.
- `src/content.js` connects the parts and highlights playable cards in hand.

The helper shows only information the server already sends to the player.
