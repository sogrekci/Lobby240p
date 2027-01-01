// Save states in the launcher. ▶ CONTINUE starts the selected game from its
// newest state that loads with the game's EmulatorJS version and core; ▼
// (or L, the gamepad's R2) opens the save picker over the game panel, and
// the GAME MENU shows the same save cards. In both, Enter / A starts from the
// chosen save and Del / X deletes it after a second press. Starting from a
// save passes its id to the player, which loads it once the game runs
// (playerSaves.js continueFrom), so this also works in popup mode.

const savesClient = LobbySavesClient.create(async (...args) => noteDeviceAnswer(await fetch(...args)));
const SAVE_PICKER_COLUMNS = 3;

// A demo game (Phase 7.4c) runs no emulator and has no saves.
function currentSaveGame(game = state.activeGame) {
  if (isDemoRomPath(game?.romPath)) return null;
  const systemId = activeGameSystemId(game);
  return systemId && game?.romPath ? { systemId, romPath: game.romPath } : null;
}

function sameSaveGame(a, b) {
  return !!a && !!b && a.systemId === b.systemId && a.romPath === b.romPath;
}

// Shows or hides CONTINUE / SAVES for the selected game. A newer selection
// wins over a slower answer.
async function refreshSaveButtons(game = state.activeGame) {
  const saveGame = currentSaveGame(game);
  state.saves = { game: saveGame, states: [], battery: [] };
  renderSaveButtons();
  if (!saveGame) return;
  let saved = null;
  try {
    saved = await savesClient.list(saveGame);
  } catch (error) {
    // A damaged index is reported when the list is opened; the buttons stay hidden.
  }
  if (!sameSaveGame(state.saves.game, saveGame)) return;
  state.saves.states = saved?.states || [];
  state.saves.battery = saved?.battery || [];
  renderSaveButtons();
}

// ---------- which states can load ----------

// What launching the game would run: the EmulatorJS version and the core
// (emulatorjs.core included; null when the core table is unknown).
function launchRuntimeFor(systemId, romPath) {
  const { version, core } = launchCoreFor(systemId, romPath);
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

// CONTINUE's save: the newest one the game loads as it is set up now, else
// the newest of all, made with another EmulatorJS version or core (Phase
// 7.7b), which CONTINUE then names in a badge.
function continueSave(states = state.saves.states) {
  if (!selectedSaveRuntime()) return null;
  return newestCompatibleSave(states) || states[0] || null;
}

// PLAY alone, or PLAY and the CONTINUE ▼ split button side by side.
function renderSaveButtons() {
  const save = continueSave();
  const runtime = selectedSaveRuntime();
  const made = save && runtime ? saveCompatibility(save, runtime) : null;
  const other = made && !made.compatible ? made : null;
  el.continue.hidden = !save;
  el.continueBadge.hidden = !other;
  el.continueBadge.textContent = other ? (other.version !== runtime.version ? other.version : String(other.core).toUpperCase()) : '';
  el.continueBtn.title = other
    ? `Continue from the newest save, made with ${other.text}: it may not load with ${runtime.version}${runtime.core ? ` / ${runtime.core}` : ''}`
    : 'Continue from the newest save';
  el.continueBtn.disabled = el.playBtn.disabled;
  el.continueMore.disabled = el.playBtn.disabled || state.saves.states.length === 0;
}

function launchFromSave(stateId) {
  const game = state.activeGame;
  const systemId = activeGameSystemId(game);
  if (!game || !systemId || !stateId || el.playBtn.disabled) return;
  const entry = state.saves.states.find((candidate) => candidate.id === stateId);
  const runtime = selectedSaveRuntime();
  if (entry && runtime && !saveCompatibility(entry, runtime).compatible) {
    const made = saveCompatibility(entry, runtime).text;
    showStatus(`THIS SAVE WAS MADE WITH ${made.toUpperCase()} — IT MAY NOT LOAD WITH ${runtime.version}${runtime.core ? ` / ${runtime.core.toUpperCase()}` : ''}.`, { scope: 'saves' });
  }
  launchGame(game, getSystemInfo(systemId), state.systemGeneration, { stateId });
}

// CONTINUE: the newest state that loads with the game's current EmulatorJS
// version and core, else the newest one with a warning (launchFromSave).
function continueActiveGame() {
  launchFromSave(continueSave()?.id);
}

// ---------- the save picker (a screen over the game panel) ----------

// ▼, L or R2: opens the picker for the selected game, or closes it.
async function toggleSavePicker() {
  if (isScreenOpen('save-picker')) {
    closeScreen();
    return;
  }
  if (!state.saves.game || !state.activeGame) return;
  if (state.saves.states.length === 0) {
    showStatus('NO SAVES FOR THIS GAME YET.', { scope: 'saves', transient: true });
    return;
  }
  const picker = { save: 0, confirmDelete: null };
  state.savePicker = picker;
  const rerender = () => renderSavePicker();
  openScreen({
    id: 'save-picker',
    commands: {
      up: () => moveSaveSelection(picker, -SAVE_PICKER_COLUMNS, rerender),
      down: () => moveSaveSelection(picker, SAVE_PICKER_COLUMNS, rerender),
      left: () => moveSaveSelection(picker, -1, rerender),
      right: () => moveSaveSelection(picker, 1, rerender),
      primary: () => startSelectedSave(picker),
      delete: () => deleteSelectedSave(picker, rerender),
      back: closeScreen,
      select: closeScreen,
      savePicker: closeScreen,
    },
    keys: { l: closeScreen },
    refresh: rerender,
    onClose: () => {
      state.savePicker = null;
    },
  });
  renderSavePicker();
  if (await reloadSaveStates() && state.savePicker === picker) renderSavePicker();
}

function renderSavePicker() {
  const picker = state.savePicker;
  if (!picker || !isScreenOpen('save-picker')) return;
  const count = state.saves.states.length;
  // Deleting the last save leaves nothing to pick.
  if (count === 0) {
    closeScreen();
    return;
  }
  picker.save = Math.max(0, Math.min(picker.save, count - 1));
  const head = screenNode('div', 'es-screen-head');
  head.appendChild(screenNode('h2', 'es-screen-title es-save-picker-title', `CONTINUE ${String(state.activeGame?.name || '').toUpperCase()} FROM…`));
  head.appendChild(screenNode('span', 'es-screen-note es-save-picker-count', `${count} ${count === 1 ? 'save' : 'saves'}`));
  const body = screenNode('div', 'es-screen-report es-save-picker');
  body.id = 'es-screen-report';
  body.appendChild(renderSaveCards(picker, renderSavePicker, { columns: SAVE_PICKER_COLUMNS }));
  const foot = screenNode('p', 'es-screen-keys es-save-picker-keys', saveKeysText());
  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', 'Choose a save');
  el.screen.replaceChildren(head, body, foot);
}

// ---------- tap or hold: Space / L2 ----------
// A tap continues from the newest compatible save; holding for
// CONTINUE_HOLD_MS opens the save picker, while a line fills under CONTINUE.
// The gamepad adapter times L2 itself and reports start, end, tap and hold.

const CONTINUE_HOLD_MS = 600;
const continueHold = { timer: null };

function showContinueHold(running) {
  el.continueHold?.classList.toggle('running', running);
}

// Space pressed (not a key repeat).
function startContinueHold() {
  if (continueHold.timer || !state.saves.game || state.saves.states.length === 0 || el.playBtn.disabled) return;
  showContinueHold(true);
  continueHold.timer = setTimeout(() => {
    continueHold.timer = null;
    showContinueHold(false);
    toggleSavePicker();
  }, CONTINUE_HOLD_MS);
}

// Space released: before the hold fired, it was a tap.
function endContinueHold() {
  if (!continueHold.timer) return;
  clearTimeout(continueHold.timer);
  continueHold.timer = null;
  showContinueHold(false);
  continueActiveGame();
}

el.continueBtn.addEventListener('click', continueActiveGame);
el.continueMore.addEventListener('click', () => { toggleSavePicker(); });

// ---------- save cards (game menu, save picker) ----------
// `view` is the screen's state: { save: selected index, confirmDelete: id }.
// Cards show the screenshot, the kind, the time and what made the state;
// ✕ DELETE (or Del / X) deletes after a second press.

function saveKeysText() {
  if (isDevicePage()) return currentInputDevice() === 'gamepad' ? 'A START FROM THIS SAVE · B BACK' : 'ENTER START FROM THIS SAVE · ESC BACK';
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
    if (entry.cheats) card.appendChild(screenNode('span', 'es-save-cheats', 'CHEATS'));
    const confirming = view.confirmDelete === entry.id;
    // A device on the home network deletes no saves (deviceView.js).
    const remove = isDevicePage() ? null : screenNode('button', `es-save-delete${confirming ? ' confirm' : ''}`, confirming ? 'PRESS AGAIN' : '✕ DELETE');
    if (remove) {
      remove.type = 'button';
      remove.tabIndex = -1;
      remove.setAttribute('aria-label', 'Delete this save');
      remove.addEventListener('click', (event) => {
        event?.stopPropagation?.();
        view.save = index;
        deleteSelectedSave(view, rerender);
      });
      card.appendChild(remove);
    }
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
  if (!entry || isDevicePage()) return;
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

// Reloads the selected game's saves (a screen shows them fresh).
async function reloadSaveStates() {
  const saveGame = state.saves.game;
  if (!saveGame) return false;
  try {
    const saved = await savesClient.list(saveGame);
    if (!sameSaveGame(state.saves.game, saveGame)) return false;
    state.saves.states = saved?.states || [];
    state.saves.battery = saved?.battery || [];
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
