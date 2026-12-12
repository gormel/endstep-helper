// Commander zone prompt: the YES_NO prompt that asks whether to put the commander into the
// command zone shows plain Yes / No buttons. Relabel them with the zone the commander goes to.
// Forge sends two kinds of this prompt (forge-game, December 2026):
//   CR 903.9a, state-based action, the card already lies in the graveyard or exile:
//     "<name>: If a commander is in a graveyard or in exile and that card was put into that zone
//      since the last time state-based actions were checked, its owner may put it into the command zone."
//     Yes -> command zone, No -> it stays where it is (zone read from the game state).
//   CR 903.9b, replacement effect: "... would be put into its owner's hand or library ... command zone instead."
//     Yes -> command zone, No -> hand or library (the prompt does not say which one).
// Since the December 2026 site update the choices are rows `.wr-ds-actions > .pk-row`: an empty
// overlay `button.pk-row-hit` (aria-labelledby) plus the label in `.pk-row-label > span[id$="-label"]`.
// Labels are stringOptions[0..1] or "Yes"/"No" (hotkeys 1 and 2 stay as they are).
// Old layout (label text inside the button) is still handled.
window.EndstepZonePrompt = (() => {
  const ZONE_NAMES = {
    graveyard: 'Graveyard', exile: 'Exile', hand: 'Hand', library: 'Library', command: 'Command zone'
  };

  function findCard(state, id) {
    if (id == null) return null;
    for (const p of state.players || []) {
      for (const zone of ['graveyard', 'exile', 'hand', 'library', 'battlefield']) {
        const c = (p[zone] || []).find((x) => String(x.id) === String(id));
        if (c) return { card: c, zone };
      }
    }
    return null;
  }

  // {yes, no, newYes, newNo} for a commander zone prompt, otherwise null.
  function labelsFor(state) {
    const pa = state?.pendingAction;
    if (!pa || pa.type !== 'YES_NO' || !/command zone/i.test(pa.message || '')) return null;
    const msg = pa.message;
    const opts = Array.isArray(pa.stringOptions) && pa.stringOptions.length >= 2 ? pa.stringOptions : ['Yes', 'No'];
    let stay;
    if (/in a graveyard or in exile/i.test(msg)) {
      const found = findCard(state, pa.sourceCardId);
      const zone = found?.card.zone ? String(found.card.zone).toLowerCase() : found?.zone;
      stay = ZONE_NAMES[zone] || 'Graveyard / Exile';
    } else if (/hand or library/i.test(msg)) {
      stay = 'Hand / Library';
    } else {
      const m = msg.match(/\b(graveyard|exile|hand|library)\b/i);
      stay = m ? ZONE_NAMES[m[1].toLowerCase()] : 'Leave it';
    }
    return { yes: opts[0], no: opts[1], newYes: ZONE_NAMES.command, newNo: stay };
  }

  // Replace the text node that holds exactly `from` inside `el` (a choice row or a button).
  // Only the text node changes, so React keeps updating the row and the click still answers.
  function relabel(el, from, to) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.nodeValue.trim();
      if (t === to) return;
      if (t === from) { n.nodeValue = to; el.dataset.eshZoneLabel = to; return; }
    }
  }

  const CHOICES = '[data-zone="decision-surface"] .pk-row, [data-zone="decision-surface"] button';

  function apply(state) {
    const l = labelsFor(state);
    if (!l) return;
    document.querySelectorAll(CHOICES).forEach((b) => { relabel(b, l.yes, l.newYes); relabel(b, l.no, l.newNo); });
  }

  function init(S) {
    let queued = false;
    const run = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; apply(S.state); });
    };
    S.subscribe(run);
    // React draws the prompt after the state arrives and may redraw it: watch the DOM too.
    const start = () => new MutationObserver(() => { if (labelsFor(S.state)) run(); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  return { init, labelsFor };
})();
