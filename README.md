# Endstep Helper

Chrome extension (Manifest V3) for [endstep.cc](https://endstep.cc): interface improvements and an in-game helper panel.

## Install

1. Open `chrome://extensions` and turn on Developer mode.
2. Click "Load unpacked" and choose this folder.
3. Open a game on endstep.cc. Alt+H shows or hides the panel.

## Structure

- `src/hook.js` runs in the page before the site's code and forwards game WebSocket messages.
- `src/state.js` rebuilds the game state from `GAME_STATE` / `GAME_DELTA` / `GAME_EVENT`.
- `src/panel.js`, `src/panel.css` draw the helper panel.
- `src/content.js` connects the parts and highlights playable cards in hand.

The helper shows only information the server already sends to the player.
