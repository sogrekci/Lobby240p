// Save states in the launcher (Phase 5b): ▶ CONTINUE starts the selected
// game from its newest save (manual or autosave), SAVES opens the game's
// save list in the sidebar (L / R2). In the list Enter/A starts from the
// chosen save, Delete/X twice deletes it, Escape/B goes back. Starting from a
// save passes its id to the player, which loads it once the game runs
// (playerSaves.js continueFrom), so this also works in popup mode.

const savesClient = LobbySavesClient.create((...args) => fetch(...args));
const SAVE_DELETE_KEYS = Object.freeze(['Delete', 'Backspace', 'x', 'X']);

function currentSaveGame(game = state.activeGame) {
  const system = state.systems[state.currentIndex];
  return system && game?.romPath ? { systemId: system.id, romPath: game.romPath } : null;
}

function sameSaveGame(a, b) {
  return !!a && !!b && a.systemId === b.systemId && a.romPath === b.romPath;
}

// Shows or hides CONTINUE / SAVES for the selected game. A newer selection
// wins over a slower answer.
async function refreshSaveButtons(game = state.activeGame) {
  const saveGame = currentSaveGame(game);
  state.saves = { game: saveGame, states: [] };
  renderSaveButtons();
  if (!saveGame) return;
  let states = [];
  try {
    states = (await savesClient.list(saveGame))?.states || [];
  } catch (error) {
    // A damaged index is reported when the list is opened; the buttons stay hidden.
    states = [];
  }
  if (!sameSaveGame(state.saves.game, saveGame)) return;
  state.saves.states = states;
  renderSaveButtons();
  if (state.discoveryMode === 'states') renderSaveStates();
}

// ---------- which states can load ----------

// What launching the game would run: the EmulatorJS version and the core it
// uses for the system (null when the core table is unknown).
function launchRuntimeFor(systemId, romPath) {
  const version = effectiveSetting('emulatorjs.version', systemId, romPath) || state.runtime.reference;
  const ejsSystem = getSystemInfo(systemId).core;
  const core = ejsSystem && state.runtime.loaded ? emulatorCoreFor(version, ejsSystem) : null;
  return { version, core: core || null };
}

// A state is a memory image of one core build: another EmulatorJS version or
// another core often cannot load it. States saved before Lobby240p recorded
// this count as the reference version; an unknown core is not held against
// them.
function saveCompatibility(entry, runtime) {
  const version = entry.ejsVersion || LobbyEmulatorJsRuntime.REFERENCE_VERSION;
  const core = entry.core || null;
  const compatible = version === runtime.version && (!core || !runtime.core || core === runtime.core);
  return { compatible, version, core, text: core ? `${version} / ${core}` : version };
}

function selectedSaveRuntime() {
  return state.saves.game ? launchRuntimeFor(state.saves.game.systemId, state.saves.game.romPath) : null;
}

// The newest state the game would load as it is set up now, or null.
function newestCompatibleSave(states = state.saves.states) {
  const runtime = selectedSaveRuntime();
  return runtime ? states.find((entry) => saveCompatibility(entry, runtime).compatible) || null : null;
}

function renderSaveButtons() {
  const hasSaves = !!newestCompatibleSave();
  el.continueBtn.hidden = !hasSaves;
  // Two rows (PLAY · CONTINUE / SAVES · FAV) when CONTINUE is shown.
  el.continueBtn.parentElement?.classList.toggle('has-saves', hasSaves);
  el.savesBtn.hidden = !state.saves.game;
  el.continueBtn.disabled = el.playBtn.disabled;
  el.savesBtn.disabled = !state.saves.game;
}

function launchFromSave(stateId) {
  const game = state.activeGame;
  const system = state.systems[state.currentIndex];
  if (!game || !system || !stateId || el.playBtn.disabled) return;
  const entry = state.saves.states.find((candidate) => candidate.id === stateId);
  const runtime = selectedSaveRuntime();
  if (entry && runtime && !saveCompatibility(entry, runtime).compatible) {
    const made = saveCompatibility(entry, runtime).text;
    showStatus(`THIS SAVE WAS MADE WITH ${made.toUpperCase()} — IT MAY NOT LOAD WITH ${runtime.version}${runtime.core ? ` / ${runtime.core.toUpperCase()}` : ''}.`, { scope: 'saves' });
  }
  launchGame(game, getSystemInfo(system.id), state.systemGeneration, { stateId });
}

// CONTINUE: the newest state that loads with the game's current EmulatorJS
// version and core.
function continueActiveGame() {
  launchFromSave(newestCompatibleSave()?.id);
}

// ---------- SAVES sidebar view ----------

function saveStateLabel(entry) {
  const runtime = selectedSaveRuntime();
  const made = runtime ? saveCompatibility(entry, runtime) : null;
  const madeText = made ? ` · ${made.compatible ? '' : '⚠ '}${made.text}` : '';
  return `${entry.kind === 'autosave' ? 'AUTOSAVE' : 'SAVE'} · ${LobbySavesClient.formatSaveTime(entry.savedAt)}${madeText}`;
}

function createSaveStateRow(entry, index) {
  const row = document.createElement('div');
  row.className = 'es-game-row es-discovery-row es-state-row';
  row.id = `es-states-option-${state.systemGeneration}-${index}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '-1');
  const picture = document.createElement(entry.screenshot ? 'img' : 'span');
  picture.className = 'es-state-shot';
  if (entry.screenshot) {
    picture.src = savesClient.screenshotUrl(state.saves.game, entry.id);
    picture.alt = '';
  }
  const label = document.createElement('span');
  label.className = 'es-state-label';
  label.textContent = index === state.activeDiscoveryIndex && state.savesView?.confirmDelete
    ? 'DEL / X AGAIN TO DELETE'
    : saveStateLabel(entry);
  row.appendChild(picture);
  row.appendChild(label);
  row.addEventListener('click', () => {
    state.activeDiscoveryIndex = index;
    activateSaveStateRow();
  });
  return row;
}

function renderSaveStates(activeIndex = state.activeDiscoveryIndex) {
  if (state.discoveryMode !== 'states') return;
  const entries = state.saves.states;
  el.sidebarTitle.textContent = `SAVES · ${entries.length}`;
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES.states.ariaLabel);
  el.sidebarList.innerHTML = '';
  state.discoveryEntries = entries;
  if (entries.length === 0) {
    state.activeDiscoveryIndex = -1;
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">NO SAVED STATES FOR THIS GAME YET. SAVE IN GAME WITH SAVE STATE, SAVE &amp; EXIT OR AUTOSAVE ON EXIT.</p>';
    return;
  }
  state.activeDiscoveryIndex = Math.max(0, Math.min(entries.length - 1, activeIndex < 0 ? 0 : activeIndex));
  entries.forEach((entry, index) => el.sidebarList.appendChild(createSaveStateRow(entry, index)));
  setActiveListRow(state.activeDiscoveryIndex);
}

async function showSaveStates() {
  if (state.discoveryMode === 'states') {
    exitDiscoveryMode();
    return;
  }
  if (!state.saves.game || !state.activeGame) return;
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive('states');
  hideStatus('discovery');
  el.searchInput.disabled = true;
  state.savesView = { confirmDelete: false };
  renderSaveStates(0);
  try {
    const states = (await savesClient.list(state.saves.game))?.states || [];
    if (state.discoveryMode !== 'states' || generation !== state.systemGeneration) return;
    state.saves.states = states;
    renderSaveButtons();
    renderSaveStates(0);
  } catch (error) {
    console.error('Save list failed:', error);
    if (state.discoveryMode === 'states') {
      showStatus(error.code === 'damaged-index'
        ? "THIS GAME'S SAVE INDEX IS DAMAGED — CHECK ITS FOLDER UNDER saves/."
        : 'THE SAVE LIST COULD NOT BE READ.', { scope: 'discovery' });
    }
  }
}

function activateSaveStateRow() {
  const entry = state.discoveryEntries[state.activeDiscoveryIndex];
  if (entry) launchFromSave(entry.id);
}

function onSaveStatesSelectionMoved() {
  if (state.savesView?.confirmDelete) {
    state.savesView.confirmDelete = false;
    renderSaveStates();
  }
}

async function deleteSaveStateRow() {
  if (state.discoveryMode !== 'states' || !state.savesView) return;
  const entry = state.discoveryEntries[state.activeDiscoveryIndex];
  if (!entry) return;
  if (!state.savesView.confirmDelete) {
    state.savesView.confirmDelete = true;
    renderSaveStates();
    return;
  }
  state.savesView.confirmDelete = false;
  const saveGame = state.saves.game;
  try {
    const { states } = await savesClient.deleteState(saveGame, entry.id);
    if (!sameSaveGame(state.saves.game, saveGame)) return;
    state.saves.states = states;
    renderSaveButtons();
    renderSaveStates();
    showStatus('SAVE DELETED.', { scope: 'discovery', transient: true });
  } catch (error) {
    console.error('Delete state failed:', error);
    showStatus('THE SAVE COULD NOT BE DELETED.', { scope: 'discovery' });
    renderSaveStates();
  }
}

el.continueBtn.addEventListener('click', continueActiveGame);
el.savesBtn.addEventListener('click', () => { showSaveStates(); });

// ---------- save cards (game menu, save picker) ----------
// `view` is the screen's state: { save: selected index, confirmDelete: id }.
// Cards show the screenshot, the kind, the time and what made the state;
// ✕ DELETE (or Del / X) deletes after a second press.

function saveKeysText() {
  return currentInputDevice() === 'gamepad'
    ? 'A START FROM THIS SAVE · X TWICE DELETE · B BACK'
    : 'ENTER START FROM THIS SAVE · DEL TWICE DELETE · ESC BACK';
}

function renderSaveCards(view, rerender, { columns = 2 } = {}) {
  const grid = screenNode('div', 'es-save-cards');
  grid.style.setProperty('--save-columns', String(columns));
  grid.setAttribute('role', 'listbox');
  grid.setAttribute('aria-label', 'Saves');
  const runtime = selectedSaveRuntime();
  state.saves.states.forEach((entry, index) => {
    const card = screenNode('div', 'es-save-card');
    card.dataset.save = String(index);
    card.setAttribute('role', 'option');
    const active = index === view.save;
    card.setAttribute('aria-selected', active ? 'true' : 'false');
    card.classList.toggle('active', active);
    const picture = screenNode(entry.screenshot ? 'img' : 'div', 'es-save-shot');
    if (entry.screenshot) {
      picture.src = savesClient.screenshotUrl(state.saves.game, entry.id);
      picture.alt = '';
    }
    card.appendChild(picture);
    const confirming = view.confirmDelete === entry.id;
    const remove = screenNode('button', `es-save-delete${confirming ? ' confirm' : ''}`, confirming ? 'PRESS AGAIN' : '✕ DELETE');
    remove.type = 'button';
    remove.tabIndex = -1;
    remove.setAttribute('aria-label', 'Delete this save');
    remove.addEventListener('click', (event) => {
      event?.stopPropagation?.();
      view.save = index;
      deleteSelectedSave(view, rerender);
    });
    card.appendChild(remove);
    card.appendChild(screenNode('span', 'es-save-kind', entry.kind === 'autosave' ? 'AUTOSAVE' : 'SAVE'));
    card.appendChild(screenNode('span', 'es-save-when', LobbySavesClient.formatSaveTime(entry.savedAt)));
    if (runtime) {
      const made = saveCompatibility(entry, runtime);
      const madeNode = screenNode('span', `es-save-made${made.compatible ? '' : ' is-other'}`, `${made.compatible ? '' : '⚠ '}${made.text}`);
      if (!made.compatible) madeNode.title = `Made with ${made.text}; this game now runs ${runtime.version}${runtime.core ? ` / ${runtime.core}` : ''}. It may not load.`;
      card.appendChild(madeNode);
    }
    card.addEventListener('click', () => {
      if (view.save === index) {
        startSelectedSave(view);
        return;
      }
      view.save = index;
      view.confirmDelete = null;
      rerender();
    });
    grid.appendChild(card);
  });
  return grid;
}

function moveSaveSelection(view, delta, rerender) {
  const count = state.saves.states.length;
  if (count === 0) return;
  const next = Math.max(0, Math.min(count - 1, view.save + delta));
  if (next === view.save && !view.confirmDelete) return;
  view.save = next;
  view.confirmDelete = null;
  rerender();
}

function startSelectedSave(view) {
  const entry = state.saves.states[view.save];
  if (!entry) return;
  closeScreen();
  launchFromSave(entry.id);
}

async function deleteSelectedSave(view, rerender) {
  const entry = state.saves.states[view.save];
  if (!entry) return;
  if (view.confirmDelete !== entry.id) {
    view.confirmDelete = entry.id;
    rerender();
    return;
  }
  view.confirmDelete = null;
  const saveGame = state.saves.game;
  try {
    const { states } = await savesClient.deleteState(saveGame, entry.id);
    if (!sameSaveGame(state.saves.game, saveGame)) return;
    state.saves.states = states;
    view.save = Math.max(0, Math.min(view.save, states.length - 1));
    renderSaveButtons();
    showStatus('SAVE DELETED.', { scope: 'saves', transient: true });
  } catch (error) {
    console.error('Delete state failed:', error);
    showStatus('THE SAVE COULD NOT BE DELETED.', { scope: 'saves' });
  }
  refreshActiveScreen();
}

// Reloads the selected game's states (a screen shows them fresh).
async function reloadSaveStates() {
  const saveGame = state.saves.game;
  if (!saveGame) return false;
  try {
    const states = (await savesClient.list(saveGame))?.states || [];
    if (!sameSaveGame(state.saves.game, saveGame)) return false;
    state.saves.states = states;
    renderSaveButtons();
    return true;
  } catch (error) {
    console.error('Save list failed:', error);
    showStatus(error.code === 'damaged-index'
      ? "THIS GAME'S SAVE INDEX IS DAMAGED — CHECK ITS FOLDER UNDER saves/."
      : 'THE SAVE LIST COULD NOT BE READ.', { scope: 'saves' });
    return false;
  }
}
