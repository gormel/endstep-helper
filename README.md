# Better Endstep

Chrome extension (Manifest V3) for [endstep.cc](https://endstep.cc): interface improvements and an in-game helper panel.

## Features

### In a game

- **Helper panel** (Helper button next to the board menu, Alt+H): turn, phase and step, whether you have priority,
  life, hand and library size, graveyard and exile of you and your opponents, untapped lands, storm count, cards playable right now, the stack and recent events.
  It uses only what the server already sends to you: of the opponent's hand you see only the cards the game revealed to you.
- **Playable cards highlighted** in your hand (off by default, "Highlight playable cards" in the Helper panel): cards the server lets you play
  that your untapped mana sources and mana pool can pay for, colors included. Approximate: cost reductions, commander tax, convoke, Treasures and the like are not counted.
- **Opponent's hand at a glance**: a click on the hand counter of an opponent's plate shows their whole hand:
  the cards they revealed from it (Thoughtseize, reveal effects, cards returned to hand in view) and still hold, the rest face down.
  The counter carries a badge with the number of known cards. Only what the game showed you;
  when cards go from that hand back to the library (Brainstorm, mulligan), all of it is face down again.
- **Auto · Confirm & pay** switch under Hold: spell and ability targets and library-search picks are sent as soon as enough are chosen,
  mana is paid with the site's Auto pay, and the energy and "Pay N life?" (fetch land) follow-up questions are answered for you.
  You are still asked when mana is short, a payment is optional, or a shock land offers to pay 2 life.
- **Attack several creatures at one target**: with a planeswalker, battle or several opponents to attack, click the creatures first, then one target.
- **Resolve stack** button on the stack panel when it holds more than two items (the site's "Yield to stack": stops if an opponent responds).
- **Library search**: a search field by name, type and oracle text; legal cards outlined in green;
  with a full selection, a click on another card swaps out the oldest pick.
- **Commander zone prompt**: Yes / No are relabelled with where the commander actually goes.
- **Main menu** in the in-game menu: back to the lobby without conceding or signing out.

### In the lobby

- **Invite friend** next to "Add a bot" at a table: friends list (online first) with a search; the invite goes to the friend as a direct message with the table link. Friends already invited to this table (found in your DMs) are marked "Invited".
- The invited friend gets a **Join** button in chat and a toast "<name> invites you to a table", with the site's notification sound
  (its own "Invite sound" volume in the Helper panel).

### Updates and bug reports

- A **"new" badge** on the Helper button when a newer GitHub Release is out, with links to the zip and the release notes.
- A **bug log** of each match that can be saved or sent to the developer (see [Bug log](#bug-log)).

## Install

1. Open `chrome://extensions` and turn on Developer mode.
2. Click "Load unpacked" and choose this folder.
3. Open a game on endstep.cc. Alt+H shows or hides the panel.

After pulling changes, press the reload button on the extension's card in `chrome://extensions`, then reload the endstep.cc tab.

When a newer [release](https://github.com/gormel/endstep-helper/releases) is out, the Helper button shows a "new" badge,
and the dropdown has a line with "Download" (the release zip) and "What's new" (the release page).
Unzip the download over the extension folder and reload the extension as above. The check runs at most every 6 hours.

## Bug log

The extension records each match so a bug can be replayed step by step:
every game message sent and received (sign-in tickets and tokens are cut out), the decision panel's text and buttons each time they change,
and the player's keys and clicks on the game screen (nothing typed into chat). The last 5 matches are kept and survive a page reload.

- When the decision panel disagrees with the server (for example, the pass button is shown while the server is not waiting on you),
  the moment is logged automatically and the panel shows "⚠ N logged".
- **Alt+M** (or **Mark**) flags the current moment by hand, with a full snapshot.
- **Alt+L** (or **Save log**) saves the current match as `endstep-log-<match>-<time>.json`.
- The note box above the log buttons adds a short description (up to 300 characters) to the saved or sent log;
  it is cleared after a successful Send Log.
- **Alt+T** (or **Send Log**) sends the current match's log as a file to the developer's Telegram bot. Logs over 49 MB are sent gzipped.
  The log goes through a Cloudflare Worker (`worker/`), which holds the bot token and chat id as secrets:
  `cd worker && npm i && npx wrangler login`, then `npx wrangler secret put TG_TOKEN` (and `TG_CHAT_ID`, `ESH_KEY`),
  `npx wrangler deploy`; put the printed address and `ESH_KEY` into `LOG_URL`/`LOG_KEY` in `src/background.js` and the address into `host_permissions` in `manifest.json`.
  To find the chat id: press Start in the bot, then `node tools/tg-secret.js <bot-token>` prints it.
  The key ships with the extension, so this hides the token from text search, not from someone who reads the code.
- `node tools/log-timeline.js <file.json> [--all] [--from s] [--to s]` prints the log as a timeline with the rebuilt game state.

## Structure

- `src/hook.js` runs in the page before the site's code and forwards game WebSocket messages.
- `src/state.js` rebuilds the game state from `GAME_STATE` / `GAME_DELTA` / `GAME_EVENT`.
- `src/recorder.js` keeps the bug log, checks the panel against the server and exports the log.
- `src/panel.js`, `src/panel.css` draw the helper panel.
- `src/sound.js` plays the site's attention sound on an incoming table invite; its volume is the "Invite sound" slider in the helper panel.
- `src/background.js` sends logs to the Worker and checks for a newer GitHub Release; `worker/index.js` is the Worker that forwards them to Telegram.
- `tools/log-timeline.js` prints a saved log as a timeline.
- `src/board-menu.js` adds "Main menu" to the in-game menu: back to the lobby without conceding or signing out.
- `src/stack-resolve.js` adds "Resolve stack" to the stack panel when it holds more than two items (runs the site's "Yield to stack", F3).
- `src/auto-confirm.js` adds the "Auto" switch under Hold: targets and library picks are sent as soon as enough are chosen, and mana is auto paid.
- `src/opp-hand.js` opens the opponent's hand on a click on their hand counter: cards they revealed and still hold, the rest face down (tracking is `knownHand()` in `src/state.js`).
- `src/content.js` connects the parts and highlights playable cards in hand (the mana check is `castable()` in `src/state.js`).

The helper shows only information the server already sends to the player.
