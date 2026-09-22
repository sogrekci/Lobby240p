// Save states and save files for the player page (Phase 5b). Connects
// EmulatorJS's documented menu hooks to the save store on disk:
//
//   Save State        EJS_onSaveState  → saves/… (+ screenshot via the adapter)
//   Load State        EJS_onLoadState  → the LOAD STATE overlay (loaded via the adapter)
//   Export Save File  EJS_onSaveSave   → saves/…/sav/
//   Import Save File  EJS_onLoadSave   → newest file from saves/…/sav/ (via the adapter)
//
// The overlay lists states newest first with screenshot, kind and time; it is
// used with arrows/D-pad, Enter/A (load), Delete/X twice (delete) and
// Escape/B (close). The game is paused while it is open. Works the same in
// the launcher's iframe and in the popup window.
(function initPlayerSaves(root) {
  'use strict';

  const TOAST_MS = 2200;
  const DELETE_KEYS = ['Delete', 'Backspace', 'x', 'X'];
  const doc = root.document;
  const client = root.LobbySavesClient.create();
  const adapter = root.LobbyEmulatorAdapter.create(() => root.EJS_emulator);

  let game = null; // { systemId, romPath, name, keep }
  let toastTimer = null;
  const overlay = {
    open: false,
    entries: [],
    index: 0,
    confirmDelete: false,
    busy: false,
    padFrame: null,
    padPrevious: [],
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
  async function saveState(kind = 'manual', state = null) {
    if (!game) throw new Error('No game');
    const bytes = state || adapter.getState();
    const screenshot = await adapter.screenshot();
    return client.saveState(game, { state: bytes, screenshot, kind, name: game.name, keep: game.keep });
  }

  // ---------- LOAD STATE overlay ----------

  function stateLabel(entry) {
    return `${entry.kind === 'autosave' ? 'AUTOSAVE' : 'SAVE'} · ${root.LobbySavesClient.formatSaveTime(entry.savedAt)}`;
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
    renderStates();
  }

  async function loadSelected() {
    const entry = overlay.entries[overlay.index];
    if (!entry || overlay.busy) return;
    overlay.busy = true;
    try {
      const bytes = await client.readState(game, entry.id);
      closeStates();
      adapter.loadState(bytes);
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
    el('states-overlay').classList.remove('open');
    root.removeEventListener('keydown', onOverlayKey, true);
    root.removeEventListener('keyup', onOverlayKey, true);
    if (overlay.padFrame !== null) root.cancelAnimationFrame(overlay.padFrame);
    overlay.padFrame = null;
    adapter.resume();
    root.focus?.();
  }

  // ---------- EmulatorJS menu hooks ----------

  function install({ systemId, romPath, name = '', keep = null }) {
    game = { systemId, romPath, name, keep };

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
    openStates,
    closeStates,
    toast,
    adapter,
    isOverlayOpen: () => overlay.open,
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));
