// The popup player's pause menu (Phase 7.9c). The in-page player's menu
// belongs to the launcher (playerHost.js); a popup window had none, so a
// gamepad alone could not leave it. Here a held Escape (0.8 s) or Select+Start
// pressed together opens RESUME · SAVE & EXIT · EXIT over the game, paused
// beneath: ↑↓, the D-pad or a stick choose, Enter / A confirm, Esc / B
// resume. EXIT closes the window, first saving the autosave slot when
// autosave on exit is on (autosave=1 from the launcher); SAVE & EXIT saves a
// state first. A Select+Start still held when the menu closes cannot reopen
// it.
(function exposePopupMenu(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyPopupMenu = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createPopupMenuApi() {
  'use strict';

  const EXIT_HOLD_MS = 800;
  const SELECT = 8;
  const START = 9;
  const STICK = 0.5;

  // win: the player page's window; doc: its document. saves() is the save API
  // (playerSaves.js), demo() a demo game's player; closeWindow ends the popup.
  function install({
    win, doc, autosave = false,
    saves = () => win.LobbyPlayerSaves || null,
    demo = () => win.LobbyDemoPlayer || null,
    closeWindow = () => win.close(),
    poll = true,
  }) {
    const menu = doc.getElementById('popup-menu');
    if (!menu) return null;
    const text = doc.getElementById('popup-menu-text');
    const items = {
      resume: doc.getElementById('popup-menu-resume'),
      save: doc.getElementById('popup-menu-save'),
      exit: doc.getElementById('popup-menu-exit'),
    };
    const state = { open: false, busy: false, failed: false, row: 0, escapeTimer: null, previous: [], previousDirections: {}, held: false };

    const adapter = () => saves()?.adapter || null;
    const canSave = () => !!saves()?.saveState && !!adapter()?.capabilities?.().state;
    // What stands still beneath the menu: the game, or a demo game's video.
    const pauseTarget = () => (adapter()?.capabilities?.().pause ? adapter() : demo());

    function visibleItems() {
      // With autosave on exit, EXIT saves already: no second save item.
      items.save.hidden = !canSave() || autosave || state.failed;
      return [items.resume, items.save, items.exit].filter((item) => !item.hidden);
    }

    function render() {
      const list = visibleItems();
      state.row = Math.max(0, Math.min(state.row, list.length - 1));
      for (const item of Object.values(items)) item.classList.toggle('selected', item === list[state.row]);
    }

    function open() {
      if (state.open) return;
      state.open = true;
      state.failed = false;
      state.row = 0;
      text.textContent = '';
      menu.classList.add('open');
      pauseTarget()?.pause();
      render();
    }

    function close() {
      if (!state.open || state.busy) return;
      state.open = false;
      menu.classList.remove('open');
      pauseTarget()?.resume();
    }

    function move(delta) {
      const list = visibleItems();
      if (list.length === 0) return;
      state.row = (state.row + delta + list.length) % list.length;
      render();
    }

    function activate() {
      visibleItems()[state.row]?.click();
    }

    // Saves (a manual state or the autosave slot) when asked, then closes the
    // window. A failed save offers EXIT without saving or RESUME.
    async function leave(kind) {
      if (state.busy) return;
      if (kind) {
        state.busy = true;
        text.textContent = 'SAVING…';
        // Some cores (PSP) write states between frames, so the game must run.
        adapter()?.resume?.();
        try {
          await saves().saveState(kind);
        } catch (error) {
          console.error('Save on exit failed:', error);
          state.busy = false;
          state.failed = true;
          state.row = 0;
          text.textContent = 'SAVE FAILED — EXIT WITHOUT SAVING?';
          adapter()?.pause?.();
          render();
          return;
        }
        state.busy = false;
      }
      closeWindow();
      // A window the browser will not close (one opened by hand) says how.
      text.textContent = 'CLOSE THIS WINDOW TO RETURN TO LOBBY240P.';
    }

    items.resume.addEventListener('click', () => close());
    items.save.addEventListener('click', () => leave('manual'));
    items.exit.addEventListener('click', () => leave(autosave && canSave() && !state.failed ? 'autosave' : null));

    function onKeydown(event) {
      if (state.open) {
        // A held Escape that opened the menu must not close it by repeating.
        if (event.repeat || state.busy) {
          event.preventDefault?.();
          event.stopPropagation?.();
          return;
        }
        if (event.key === 'ArrowUp') move(-1);
        else if (event.key === 'ArrowDown' || event.key === 'Tab') move(event.key === 'Tab' && event.shiftKey ? -1 : 1);
        else if (event.key === 'Enter' || event.key === ' ') activate();
        else if (event.key === 'Escape') close();
        // Every key stays in the menu while it is open.
        event.preventDefault?.();
        event.stopPropagation?.();
        return;
      }
      if (event.key === 'Escape' && !event.repeat && state.escapeTimer === null) {
        state.escapeTimer = win.setTimeout(() => {
          state.escapeTimer = null;
          open();
        }, EXIT_HOLD_MS);
      }
    }

    function onKeyup(event) {
      if (event.key !== 'Escape') return;
      win.clearTimeout(state.escapeTimer);
      state.escapeTimer = null;
    }

    // The first standard gamepad: Select+Start opens the menu; inside it the
    // D-pad or either stick choose, A confirms and B resumes.
    function pollPad(pads) {
      const pad = [...(pads || [])].find((candidate) => candidate && candidate.mapping === 'standard');
      if (!pad) return;
      const pressed = pad.buttons.map((button) => button.pressed === true || Number(button.value) >= 0.5);
      const axes = pad.axes || [];
      const directions = {
        up: pressed[12] || axes[1] < -STICK || axes[3] < -STICK,
        down: pressed[13] || axes[1] > STICK || axes[3] > STICK,
      };
      const edge = (index) => pressed[index] && !state.previous[index];
      const turned = (name) => directions[name] && !state.previousDirections[name];
      const both = pressed[SELECT] && pressed[START];
      if (state.open) {
        state.held = both;
        if (turned('up')) move(-1);
        if (turned('down')) move(1);
        if (edge(0)) activate();
        else if (edge(1)) close();
      } else if (both) {
        if (!state.held) {
          state.held = true;
          open();
        }
      } else {
        state.held = false;
      }
      state.previous = pressed;
      state.previousDirections = directions;
    }

    win.addEventListener('keydown', onKeydown, true);
    win.addEventListener('keyup', onKeyup, true);
    if (poll && typeof win.requestAnimationFrame === 'function' && typeof win.navigator?.getGamepads === 'function') {
      const tick = () => {
        pollPad(win.navigator.getGamepads());
        win.requestAnimationFrame(tick);
      };
      win.requestAnimationFrame(tick);
    }

    return Object.freeze({ open, close, move, pollPad, isOpen: () => state.open });
  }

  return Object.freeze({ install, EXIT_HOLD_MS });
}));
