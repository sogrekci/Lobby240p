// The popup player's pause menu (Phase 7.9c). The in-page player's menu
// belongs to the launcher (playerHost.js); a popup window had none, so a
// gamepad alone could not leave it. Here a held Escape (0.8 s), Select+Start
// pressed together, the ✕ button (shown with the hint when the mouse moves)
// or leaving fullscreen while the game plays opens RESUME · SAVE & EXIT ·
// EXIT · FULLSCREEN over the game, paused beneath: ↑↓, the D-pad or a stick
// choose, Enter / A confirm, Esc / B resume. EXIT closes the window, first
// saving the autosave slot when autosave on exit is on (autosave=1 from the
// launcher); SAVE & EXIT saves a state first. A Select+Start still held when
// the menu closes cannot reopen it.
//
// Fullscreen is the whole page's (fullscreen=1 from the launcher), so the
// menu and the hint show in it. In fullscreen the browser takes the first
// Escape to leave it and no page can stop that (Safari has no Keyboard
// Lock), hence leaving fullscreen opens the menu. Fullscreen needs a click
// or key in this window: refused when the game starts, it is asked for
// again at the first one.
(function exposePopupMenu(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyPopupMenu = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createPopupMenuApi() {
  'use strict';

  const EXIT_HOLD_MS = 800;
  const HINT_MS = 4000;
  const CONTROLS_MS = 2500;
  const ESCAPE_GUARD_MS = 500;
  const SELECT = 8;
  const START = 9;
  const STICK = 0.5;

  // win: the player page's window; doc: its document. saves() is the save API
  // (playerSaves.js), demo() a demo game's player; closeWindow ends the popup.
  function install({
    win, doc, autosave = false, fullscreen = false,
    saves = () => win.LobbyPlayerSaves || null,
    demo = () => win.LobbyDemoPlayer || null,
    closeWindow = () => win.close(),
    poll = true,
    now = () => Date.now(),
  }) {
    const menu = doc.getElementById('popup-menu');
    if (!menu) return null;
    const text = doc.getElementById('popup-menu-text');
    const items = {
      resume: doc.getElementById('popup-menu-resume'),
      save: doc.getElementById('popup-menu-save'),
      exit: doc.getElementById('popup-menu-exit'),
      fullscreen: doc.getElementById('popup-menu-fullscreen'),
    };
    const resumeHelp = doc.getElementById('popup-menu-resume-help');
    const hint = doc.getElementById('popup-hint');
    const button = doc.getElementById('popup-menu-button');
    const state = {
      open: false, busy: false, failed: false, row: 0, escapeTimer: null, previous: [], previousDirections: {}, held: false,
      started: false, wantFullscreen: false, leavingFullscreen: false, escapeGuardUntil: 0, hintTimer: null, controlsTimer: null,
    };

    const adapter = () => saves()?.adapter || null;
    const canSave = () => !!saves()?.saveState && !!adapter()?.capabilities?.().state;
    // An arcade game is closed to store its scores: nothing to go back to.
    const gameClosed = () => !!adapter()?.isGameClosed?.();
    // What stands still beneath the menu: the game, or a demo game's video.
    const pauseTarget = () => (adapter()?.capabilities?.().pause ? adapter() : demo());

    function visibleItems() {
      items.resume.hidden = gameClosed();
      if (resumeHelp) resumeHelp.hidden = gameClosed();
      // With autosave on exit, EXIT saves already: no second save item.
      items.save.hidden = !canSave() || autosave || state.failed;
      if (items.fullscreen) {
        items.fullscreen.hidden = state.failed || doc.fullscreenEnabled === false || typeof doc.documentElement?.requestFullscreen !== 'function';
        items.fullscreen.textContent = doc.fullscreenElement ? 'LEAVE FULLSCREEN' : 'FULLSCREEN';
      }
      return [items.resume, items.save, items.exit, items.fullscreen].filter((item) => item && !item.hidden);
    }

    // ---------- the hint, the ✕ button and fullscreen ----------

    function showHint(ms = HINT_MS) {
      if (!hint) return;
      hint.classList.add('visible');
      win.clearTimeout(state.hintTimer);
      state.hintTimer = win.setTimeout(() => hint.classList.remove('visible'), ms);
    }

    function showControls() {
      if (!button || state.open) return;
      button.classList.add('visible');
      win.clearTimeout(state.controlsTimer);
      state.controlsTimer = win.setTimeout(() => button.classList.remove('visible'), CONTROLS_MS);
      showHint(CONTROLS_MS);
    }

    function enterFullscreen() {
      const page = doc.documentElement;
      if (doc.fullscreenElement || typeof page?.requestFullscreen !== 'function') return;
      state.wantFullscreen = false;
      Promise.resolve()
        .then(() => page.requestFullscreen())
        .catch(() => {
          // No click or key in this window yet: ask again at the first one.
          state.wantFullscreen = true;
        });
    }

    function leaveFullscreen() {
      if (!doc.fullscreenElement) return;
      state.leavingFullscreen = true;
      Promise.resolve()
        .then(() => doc.exitFullscreen())
        .catch(() => { state.leavingFullscreen = false; });
    }

    function onFullscreenChange() {
      if (doc.fullscreenElement) {
        if (state.started && !state.open) showHint();
        return;
      }
      if (state.leavingFullscreen) {
        state.leavingFullscreen = false;
        return;
      }
      if (!state.started || state.open) return;
      // The Escape that left fullscreen may reach the page too: it must not
      // close the menu it opened.
      state.escapeGuardUntil = now() + ESCAPE_GUARD_MS;
      open();
    }

    // The first click or key in the window may give the fullscreen the
    // launcher asked for (fullscreen=1).
    function onActivation(event) {
      if (!state.wantFullscreen || state.open || event?.key === 'Escape') return;
      enterFullscreen();
    }

    // The game (or a demo game's video) runs: the hint says how to reach the
    // menu, and fullscreen is asked for.
    function gameStarted() {
      if (state.started) return;
      state.started = true;
      // The menu was opened while the game loaded: it starts paused.
      if (state.open) pauseTarget()?.pause();
      else showHint();
      if (fullscreen) enterFullscreen();
    }

    function render() {
      const list = visibleItems();
      state.row = Math.max(0, Math.min(state.row, list.length - 1));
      for (const item of Object.values(items)) item?.classList.toggle('selected', item === list[state.row]);
    }

    function open() {
      if (state.open) return;
      state.open = true;
      state.failed = false;
      state.unstored = false;
      state.row = 0;
      text.textContent = '';
      button?.classList.remove('visible');
      hint?.classList.remove('visible');
      menu.classList.add('open');
      pauseTarget()?.pause();
      render();
    }

    function close() {
      if (!state.open || state.busy || gameClosed()) return;
      state.open = false;
      menu.classList.remove('open');
      // Opened over the LOAD STATE list, which keeps the game paused.
      if (saves()?.isOverlayOpen?.()) adapter()?.allowRedraws?.();
      else pauseTarget()?.resume();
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
        // Some cores (PSP) write states between frames, so the game must run
        // until the state is taken.
        let running = true;
        const stop = () => {
          if (running) {
            adapter()?.pause?.();
            adapter()?.holdRedraws?.(); // no frame while the state goes to the disk
          }
          running = false;
        };
        adapter()?.resume?.();
        try {
          await saves().saveState(kind, null, stop);
        } catch (error) {
          console.error('Save on exit failed:', error);
          state.busy = false;
          state.failed = true;
          state.row = 0;
          text.textContent = 'SAVE FAILED — EXIT WITHOUT SAVING?';
          render();
          stop(); // also when no state could be taken
          adapter()?.allowRedraws?.();
          return;
        }
        stop();
        state.busy = false;
      }
      // The game's own saves (battery memory) are stored before the window goes.
      const storing = saves()?.leaveGame?.();
      if (storing) {
        state.busy = true;
        text.textContent = 'SAVING…';
        const stored = await storing;
        state.busy = false;
        // Said once; the next EXIT closes the window.
        if (!stored && !state.unstored) {
          console.error('The game\'s own saves may not have been stored.');
          state.unstored = true;
          state.failed = true; // the state, if one was asked for, is saved
          state.row = Math.max(0, visibleItems().indexOf(items.exit));
          text.textContent = `${saves()?.unstoredText?.() || 'THE GAME\'S OWN SAVE OR SCORE'} MAY NOT BE STORED. EXIT?`;
          render();
          return;
        }
      }
      closeWindow();
      // A window the browser will not close (one opened by hand) says how.
      text.textContent = 'CLOSE THIS WINDOW TO RETURN TO LOBBY240P.';
      render();
    }

    items.resume.addEventListener('click', () => close());
    items.save.addEventListener('click', () => leave('manual'));
    items.exit.addEventListener('click', () => leave(autosave && canSave() && !state.failed ? 'autosave' : null));
    // FULLSCREEN: closes the menu, then switches fullscreen.
    items.fullscreen?.addEventListener('click', () => {
      if (state.busy) return;
      const leaving = !!doc.fullscreenElement;
      close();
      if (leaving) leaveFullscreen();
      else enterFullscreen();
    });
    button?.addEventListener('click', () => open());

    function onKeydown(event) {
      onActivation(event);
      if (state.open) {
        // A held Escape that opened the menu must not close it by repeating.
        const leftFullscreen = event.key === 'Escape' && now() < state.escapeGuardUntil;
        if (event.repeat || state.busy || leftFullscreen) {
          event.preventDefault?.();
          event.stopImmediatePropagation?.();
          return;
        }
        if (event.key === 'ArrowUp') move(-1);
        else if (event.key === 'ArrowDown' || event.key === 'Tab') move(event.key === 'Tab' && event.shiftKey ? -1 : 1);
        else if (event.key === 'Enter' || event.key === ' ') activate();
        else if (event.key === 'Escape') close();
        // Every key stays in the menu while it is open: the LOAD STATE list
        // (playerSaves.js) listens on this window too.
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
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
    win.addEventListener('pointerdown', onActivation, true);
    win.addEventListener('mousemove', () => { if (state.started) showControls(); }, true);
    doc.addEventListener?.('fullscreenchange', onFullscreenChange);
    if (poll && typeof win.requestAnimationFrame === 'function' && typeof win.navigator?.getGamepads === 'function') {
      const tick = () => {
        pollPad(win.navigator.getGamepads());
        win.requestAnimationFrame(tick);
      };
      win.requestAnimationFrame(tick);
    }

    return Object.freeze({ open, close, move, pollPad, gameStarted, isOpen: () => state.open });
  }

  return Object.freeze({ install, EXIT_HOLD_MS });
}));
