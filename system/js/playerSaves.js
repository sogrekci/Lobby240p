// Save states and save files for the player page (Phase 5b). Connects
// EmulatorJS's documented menu hooks to the save store on disk:
//
//   Save State        EJS_onSaveState  → saves/… (+ screenshot via the adapter)
//   Load State        EJS_onLoadState  → the LOAD STATE overlay (loaded via the adapter)
//   Export Save File  EJS_onSaveSave   → saves/…/sav/
//   Import Save File  EJS_onLoadSave   → newest file from saves/…/sav/ (via the adapter)
//
// The game's own saves are copied to disk by batterySaves.js, wired up here.
//
// The overlay lists states newest first with screenshot, kind and time; it is
// used with arrows/D-pad, Enter/A (load), Delete/X twice (delete) and
// Escape/B or CLOSE (close). The game is paused while it is open. Works the
// same in the launcher's iframe and in the popup window.
(function initPlayerSaves(root) {
  'use strict';

  const TOAST_MS = 2200;
  const DELETE_KEYS = ['Delete', 'Backspace', 'x', 'X'];
  const doc = root.document;
  const client = root.LobbySavesClient.create();
  const adapter = root.LobbyEmulatorAdapter.create(() => root.EJS_emulator);

  let game = null; // { systemId, romPath, name, keep, ejsVersion }
  let battery = null; // batterySaves.js for this game
  let menuOpen = () => false; // the pause menu is open (over the list too)
  let saving = 0; // saves on their way to the disk
  let toastTimer = null;
  const overlay = {
    open: false,
    entries: [],
    index: 0,
    confirmDelete: false,
    busy: false,
    padFrame: null,
    padPrevious: [],
    warned: null, // the state that choosing again loads, own save on disk or not
  };

  const el = (id) => doc.getElementById(id);

  function toast(text) {
    const node = el('player-toast');
    if (!node) return;
    node.textContent = text;
    node.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('visible'), TOAST_MS);
  }

  // Saves the current game (or `state` bytes EmulatorJS already captured).
  // onTaken: called once the state and its picture are taken, before they go
  // to the disk (an exit stops the game there).
  async function saveState(kind = 'manual', state = null, onTaken = null) {
    if (!game) throw new Error('No game');
    saving++;
    try {
      const bytes = state || adapter.getState();
      const cheats = adapter.wasCheated();
      const screenshot = await adapter.screenshot();
      onTaken?.();
      return await client.saveState(game, {
        state: bytes, screenshot, kind, name: game.name, keep: game.keep, ejsVersion: game.ejsVersion, core: adapter.coreName(), cheats,
      });
    } finally {
      saving--;
    }
  }

  // ---------- LOAD STATE overlay ----------

  function stateLabel(entry) {
    return `${entry.kind === 'autosave' ? 'AUTOSAVE' : 'SAVE'} · ${root.LobbySavesClient.formatSaveTime(entry.savedAt)}${entry.cheats ? ' · CHEATS' : ''}`;
  }

  function renderStates() {
    const list = el('states-list');
    list.replaceChildren();
    if (overlay.entries.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'states-empty';
      empty.textContent = 'NO SAVED STATES FOR THIS GAME YET.';
      list.append(empty);
      return;
    }
    overlay.entries.forEach((entry, index) => {
      const row = doc.createElement('div');
      row.className = 'state-row';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', index === overlay.index ? 'true' : 'false');
      if (index === overlay.index) row.classList.add('selected');
      const picture = doc.createElement(entry.screenshot ? 'img' : 'div');
      picture.className = 'state-shot';
      if (entry.screenshot) {
        picture.src = client.screenshotUrl(game, entry.id);
        picture.alt = '';
      }
      const label = doc.createElement('span');
      label.className = 'state-label';
      label.textContent = index === overlay.index && overlay.confirmDelete
        ? 'PRESS DEL / X AGAIN TO DELETE'
        : stateLabel(entry);
      row.append(picture, label);
      row.addEventListener('click', () => {
        overlay.index = index;
        loadSelected();
      });
      list.append(row);
    });
    list.querySelector('.state-row.selected')?.scrollIntoView?.({ block: 'nearest' });
  }

  function moveSelection(delta) {
    if (overlay.entries.length === 0) return;
    overlay.index = (overlay.index + delta + overlay.entries.length) % overlay.entries.length;
    overlay.confirmDelete = false;
    overlay.warned = null;
    renderStates();
  }

  async function loadSelected() {
    const entry = overlay.entries[overlay.index];
    if (!entry || overlay.busy) return;
    overlay.busy = true;
    try {
      const bytes = await client.readState(game, entry.id);
      // Said for each state; choosing the same one again loads it. Not once
      // the list was closed while this waited.
      const agreed = overlay.warned === entry.id;
      overlay.warned = null;
      const kept = agreed || await ownSaveKept();
      if (!overlay.open || !overlay.entries.includes(entry)) return;
      if (!kept) {
        if (overlay.entries[overlay.index] === entry) overlay.warned = entry.id;
        toast(`${saveText(battery?.heldOther?.())} IS NOT ON DISK YET — AGAIN LOADS THE STATE ANYWAY`);
        return;
      }
      closeStates();
      adapter.loadState(bytes);
      if (entry.cheats) adapter.markCheated();
      toast('STATE LOADED');
    } catch (error) {
      console.error('Load state failed:', error);
      toast('THE STATE COULD NOT BE LOADED');
    } finally {
      overlay.busy = false;
    }
  }

  async function deleteSelected() {
    const entry = overlay.entries[overlay.index];
    if (!entry || overlay.busy) return;
    if (!overlay.confirmDelete) {
      overlay.confirmDelete = true;
      renderStates();
      return;
    }
    overlay.busy = true;
    try {
      const { states } = await client.deleteState(game, entry.id);
      overlay.entries = states;
      overlay.index = Math.min(overlay.index, Math.max(0, states.length - 1));
      toast('STATE DELETED');
    } catch (error) {
      console.error('Delete state failed:', error);
      toast('THE STATE COULD NOT BE DELETED');
    } finally {
      overlay.confirmDelete = false;
      overlay.busy = false;
      renderStates();
    }
  }

  // Capture phase on the window: while the overlay is open no key reaches
  // EmulatorJS (or the page's other listeners).
  function onOverlayKey(event) {
    if (!overlay.open) return;
    event.stopImmediatePropagation();
    if (event.type !== 'keydown') return;
    event.preventDefault();
    if (event.repeat && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (event.key === 'ArrowUp') moveSelection(-1);
    else if (event.key === 'ArrowDown') moveSelection(1);
    else if (event.key === 'Enter' || event.key === ' ') loadSelected();
    else if (DELETE_KEYS.includes(event.key)) deleteSelected();
    else if (event.key === 'Escape') closeStates();
  }

  function pollOverlayPad() {
    overlay.padFrame = null;
    if (!overlay.open) return;
    if (menuOpen()) {
      // The pause menu over the list has the pad; what is held when it
      // closes is only recorded (as when the list opens).
      overlay.padPrevious = [];
      overlay.padFrame = root.requestAnimationFrame(pollOverlayPad);
      return;
    }
    const pad = [...(root.navigator.getGamepads?.() || [])].find((candidate) => candidate?.mapping === 'standard');
    if (pad) {
      const pressed = pad.buttons.map((button) => button.pressed === true);
      const edge = (index) => pressed[index] && !overlay.padPrevious[index];
      // The first poll only records what is already held (e.g. the button
      // that opened the menu).
      if (overlay.padPrevious.length) {
        if (edge(12)) moveSelection(-1);
        if (edge(13)) moveSelection(1);
        if (edge(0)) loadSelected();
        if (edge(2)) deleteSelected();
        if (edge(1)) closeStates();
      }
      overlay.padPrevious = pressed;
    }
    if (overlay.open) overlay.padFrame = root.requestAnimationFrame(pollOverlayPad);
  }

  async function openStates() {
    if (overlay.open || !game) return;
    if (!adapter.capabilities().state) {
      toast('LOADING STATES IS NOT AVAILABLE IN THIS EMULATORJS VERSION');
      return;
    }
    overlay.open = true;
    overlay.entries = [];
    overlay.index = 0;
    overlay.confirmDelete = false;
    overlay.padPrevious = [];
    adapter.pause();
    el('states-overlay').classList.add('open');
    root.addEventListener('keydown', onOverlayKey, true);
    root.addEventListener('keyup', onOverlayKey, true);
    el('states-overlay').focus?.({ preventScroll: true });
    overlay.padFrame = root.requestAnimationFrame(pollOverlayPad);
    try {
      overlay.entries = (await client.list(game)).states;
    } catch (error) {
      console.error('Save list failed:', error);
      toast('THE SAVE LIST COULD NOT BE READ');
    }
    if (overlay.open) renderStates();
  }

  function closeStates() {
    if (!overlay.open) return;
    overlay.open = false;
    overlay.warned = null;
    el('states-overlay').classList.remove('open');
    root.removeEventListener('keydown', onOverlayKey, true);
    root.removeEventListener('keyup', onOverlayKey, true);
    if (overlay.padFrame !== null) root.cancelAnimationFrame(overlay.padFrame);
    overlay.padFrame = null;
    if (!menuOpen()) adapter.resume(); // else the pause menu does
    root.focus?.();
  }

  // ---------- CONTINUE / start from a save ----------

  // This game's own save, or the one of another game (by its name) that the
  // browser still held under the same file name.
  function saveText(other) {
    return other ? `THE SAVE OF ANOTHER GAME (${other.toUpperCase()})` : 'THE GAME\'S OWN SAVE';
  }

  // A state brings the in-game save of its time with it. Whether the one the
  // browser had when the game started is safe on disk first.
  function ownSaveKept() {
    return battery ? battery.beforeStateLoad() : Promise.resolve(true);
  }

  // EmulatorJS's own EJS_loadStateURL loads 10 ms after the game starts,
  // before the first frame; PSP ignores a state that early (measured
  // 2026-09-22: a load at frame 12 works). So the state is downloaded while
  // the game boots and loaded once the core has run START_FRAMES frames
  // (in Safari frames only run after PRESS START). Without a frame counter
  // it waits START_FALLBACK_MS after the game started.
  const START_FRAMES = 30;
  const START_FALLBACK_MS = 1000;
  const START_TIMEOUT_MS = 120000;
  const START_POLL_MS = 100;

  function continueFrom(stateId) {
    if (!game) return Promise.resolve(false);
    const download = client.readState(game, stateId);
    download.catch(() => {}); // reported below
    const marked = client.list(game).then(({ states }) => states.find(({ id }) => id === stateId)?.cheats === true)
      .catch(() => false);
    const startedAt = Date.now();
    let runningSince = null;
    return new Promise((resolve) => {
      const timer = setInterval(async () => {
        const ejs = root.EJS_emulator;
        const frames = adapter.frameCount();
        if (ejs?.started && runningSince === null) runningSince = Date.now();
        const ready = adapter.capabilities().state && (frames !== null
          ? frames >= START_FRAMES
          : runningSince !== null && Date.now() - runningSince >= START_FALLBACK_MS);
        if (!ready) {
          if (Date.now() - startedAt > START_TIMEOUT_MS) {
            clearInterval(timer);
            toast('THE SAVE COULD NOT BE LOADED — THE GAME STARTED FROM THE BEGINNING');
            resolve(false);
          }
          return;
        }
        clearInterval(timer);
        try {
          const state = await download;
          if (!await ownSaveKept()) {
            toast(`NOT CONTINUED — ${saveText(battery?.heldOther?.())} COULD NOT BE COPIED TO DISK FIRST`);
            resolve(false);
            return;
          }
          adapter.loadState(state);
          if (await marked) adapter.markCheated();
          toast('CONTINUED FROM SAVE');
          resolve(true);
        } catch (error) {
          console.error('Continue failed:', error);
          toast('THE SAVE COULD NOT BE LOADED — THE GAME STARTED FROM THE BEGINNING');
          resolve(false);
        }
      }, START_POLL_MS);
    });
  }

  // ---------- the game's own saves (batterySaves.js) ----------

  function browserStorage() {
    try {
      return root.localStorage || null;
    } catch (error) {
      return null;
    }
  }

  // Arcade scores need hiscore.dat in the core's folder; without it the game
  // plays as usual.
  async function prepareScores() {
    if (!adapter.isArcade()) return;
    try {
      adapter.writeHiscoreDat(await client.readHiscoreDat());
    } catch (error) {
      console.error('Arcade scores will not be kept:', error);
    }
  }

  // The arcade game's cheat file, which the launcher has asked the server for
  // (playerCheats.js). Without it the game only has no cheats.
  async function prepareCheats() {
    if (!adapter.isArcade()) return;
    try {
      adapter.writeCheatFiles(await root.parent?.LobbyPlayerHost?.cheatFiles?.() || []);
    } catch (error) {
      console.error('The cheats could not be read:', error);
    }
  }

  // EJS_ready: the game has not been loaded yet.
  function emulatorReady() {
    if (battery) adapter.beforeStart(() => Promise.all([battery.beforeStart(), prepareScores(), prepareCheats()]));
  }

  function gameStarted() {
    if (adapter.isArcade()) adapter.clearArcadeCheats();
    adapter.noteCheats();
    battery?.gameStarted();
  }

  // The player is about to close: a promise of whether the game's own saves
  // are stored, or null when there is nothing to wait for.
  function leaveGame() {
    return battery ? battery.leave() : adapter.storeSaveFiles();
  }

  // Whose save leaveGame() could not store, for "… MAY NOT BE STORED".
  function unstoredText() {
    const { own = true, other = null } = battery?.unstored() || {};
    if (other && own) return `THIS GAME'S SAVE AND THAT OF ${other.toUpperCase()}`;
    return other ? saveText(other) : 'THE GAME\'S OWN SAVE OR SCORE';
  }

  // ---------- EmulatorJS menu hooks ----------

  // isMenuOpen: whether the pause menu (the popup's or the launcher's) is open.
  function install({ systemId, romPath, name = '', keep = null, ejsVersion = null, isMenuOpen = () => false }) {
    game = { systemId, romPath, name, keep, ejsVersion };
    menuOpen = isMenuOpen;
    battery = root.LobbyBatterySaves?.create({
      game, client, adapter, storage: browserStorage(),
      onError: (error, other) => toast(`${saveText(other)} COULD NOT BE COPIED TO DISK`),
    }) || null;
    el('states-close')?.addEventListener('click', closeStates);

    root.EJS_onSaveState = ({ state } = {}) => {
      if (!state) return;
      saveState('manual', state)
        .then(() => toast('STATE SAVED'))
        .catch((error) => {
          console.error('Save state failed:', error);
          toast('THE STATE COULD NOT BE SAVED');
        });
    };
    root.EJS_onLoadState = () => { openStates(); };
    root.EJS_onSaveSave = ({ save } = {}) => {
      if (!save) {
        toast('THIS GAME HAS NO SAVE FILE YET');
        return;
      }
      client.saveSav(game, { data: save, fileName: adapter.saveFileName(), name })
        .then(() => toast('SAVE FILE EXPORTED'))
        .catch((error) => {
          console.error('Export save file failed:', error);
          toast('THE SAVE FILE COULD NOT BE EXPORTED');
        });
    };
    root.EJS_onLoadSave = async () => {
      if (!adapter.capabilities().saveFile) {
        toast('IMPORTING SAVE FILES IS NOT AVAILABLE IN THIS EMULATORJS VERSION');
        return;
      }
      try {
        const data = await client.readNewestSav(game);
        if (!data) {
          toast('NO EXPORTED SAVE FILE FOR THIS GAME');
          return;
        }
        adapter.importSaveFile(data);
        toast('SAVE FILE IMPORTED');
      } catch (error) {
        console.error('Import save file failed:', error);
        toast('THE SAVE FILE COULD NOT BE IMPORTED');
      }
    };
  }

  root.LobbyPlayerSaves = Object.freeze({
    install,
    saveState,
    continueFrom,
    openStates,
    closeStates,
    toast,
    adapter,
    emulatorReady,
    gameStarted,
    leaveGame,
    unstoredText,
    isOverlayOpen: () => overlay.open,
    isSaving: () => saving > 0,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
