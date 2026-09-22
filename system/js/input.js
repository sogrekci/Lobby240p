// Input: keyboard shortcuts, arrow buttons and the gamepad adapter wiring.
// All input converges on the same semantic operations. Loaded last among the
// launcher scripts because it also starts the application.

function isLauncherInputBlocked() {
  return isInlinePlayerActive() ||
    !!(document.getElementById('splash-screen') || document.getElementById('fullscreen-prompt'));
}

function focusLauncherList() {
  if (document.activeElement === el.searchInput) el.searchInput.blur?.();
  el.sidebarList.focus?.({ preventScroll: true });
}

function activateCurrentAction(source = 'keyboard') {
  if (isLauncherInputBlocked()) return;
  if (state.discoveryMode === 'settings') {
    activateSettingsRow();
    return;
  }
  if (state.discoveryMode === 'states') {
    activateSaveStateRow();
    return;
  }
  if (state.discoveryMode === 'diagnostics') {
    toggleBiosAllSystems();
    return;
  }
  if (state.discoveryMode) {
    const entry = state.discoveryEntries[state.activeDiscoveryIndex];
    if (entry) navigateToDiscoveryGame(entry.record);
    return;
  }
  if (el.playBtn.disabled || !state.activeGame) return;
  state.activationSource = source;
  try {
    el.playBtn.click();
  } finally {
    state.activationSource = null;
  }
}

// Left/Right: change the selected setting in SETTINGS, otherwise the system.
function horizontalAction(delta) {
  if (state.discoveryMode === 'settings') adjustActiveSetting(delta);
  else stepSystem(delta);
}

function backNavigation() {
  if (!state.discoveryMode) return false;
  exitDiscoveryMode();
  return true;
}

// Library views stepped through with L1/R1 or PageUp/PageDown; null is the
// normal game list. SETTINGS and LIBRARY HEALTH have their own buttons.
const VIEW_CYCLE = Object.freeze([null, 'recent', 'favorites', 'most-played', 'never-played', 'forgotten']);

function stepDiscoveryView(delta) {
  if (state.systems.length === 0) return;
  const index = Math.max(0, VIEW_CYCLE.indexOf(state.discoveryMode));
  const next = VIEW_CYCLE[(index + delta + VIEW_CYCLE.length) % VIEW_CYCLE.length];
  if (next === null) exitDiscoveryMode();
  else discoveryButtons[next].click();
}

// SETTINGS (Start / M) and LIBRARY HEALTH (Select / H) open, or close when
// already open.
function toggleDiscoveryView(mode) {
  if (state.discoveryMode === mode) exitDiscoveryMode();
  else discoveryButtons[mode].click();
}

function toggleFavoriteShortcut() {
  if ((!state.discoveryMode || state.discoveryMode === 'favorites') && !el.favoriteBtn.disabled) {
    el.favoriteBtn.click();
  }
}

function surpriseShortcut() {
  if (!el.surpriseBtn.disabled) el.surpriseBtn.click();
}

// Letter shortcuts avoid the keys games commonly use (A S D Z X C, arrows,
// Enter). They are ignored while typing in search and with Ctrl/Cmd/Alt, so
// browser shortcuts such as Cmd+R keep working.
const LAUNCHER_KEY_SHORTCUTS = Object.freeze({
  PageUp: () => stepDiscoveryView(-1),
  PageDown: () => stepDiscoveryView(1),
  f: toggleFavoriteShortcut,
  r: surpriseShortcut,
  h: () => toggleDiscoveryView('diagnostics'),
  m: () => toggleDiscoveryView('settings'),
  l: () => showSaveStates(),
});

el.arrowLeft.addEventListener('click', () => stepSystem(-1));
el.arrowRight.addEventListener('click', () => stepSystem(1));
function handleLauncherKeydown(e) {
  // While the splash or fullscreen prompt is still in the DOM, the launcher's
  // keyboard shortcuts stay disabled; those overlays own the keyboard.
  if (isLauncherInputBlocked()) return;

  const inSearch = document.activeElement === el.searchInput;

  if (e.key === 'Escape') {
    if (state.discoveryMode) {
      e.preventDefault();
      backNavigation();
      return;
    }
    if (inSearch) {
      e.preventDefault();
      if (el.searchInput.value) {
        el.searchInput.value = '';
        applySearch('');
      } else {
        focusLauncherList();
      }
      return;
    }
    return;
  }

  if (e.key === '/' && !inSearch) {
    e.preventDefault();
    el.searchInput.focus();
    return;
  }

  // In the SAVES list Delete / Backspace / X delete (after a second press).
  if (state.discoveryMode === 'states' && SAVE_DELETE_KEYS.includes(e.key) && !inSearch) {
    e.preventDefault();
    deleteSaveStateRow();
    return;
  }

  const shortcut = LAUNCHER_KEY_SHORTCUTS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (shortcut && !inSearch && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    focusLauncherList();
    shortcut();
    return;
  }

  // Left/Right change the system only when focus is NOT in the search box,
  // so caret movement keeps working while typing. In SETTINGS they change the
  // selected value instead.
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inSearch) {
    if (state.discoveryMode === 'settings') e.preventDefault();
    horizontalAction(e.key === 'ArrowLeft' ? -1 : 1);
    return;
  }

  if (e.key === 'ArrowUp') { e.preventDefault(); moveGameSelection(-1); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); moveGameSelection(1); return; }

  if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
    e.preventDefault();
    activateCurrentAction('keyboard');
  }
}
document.addEventListener('keydown', handleLauncherKeydown);

function initializeGamepadNavigation() {
  if (state.gamepadNavigation || !window.LobbyGamepadNavigation?.create) return;
  state.gamepadNavigation = window.LobbyGamepadNavigation.create({
    window,
    navigator: window.navigator,
    isBlocked: isLauncherInputBlocked,
    actions: Object.fromEntries(Object.entries({
      onUp: () => { focusLauncherList(); moveGameSelection(-1); },
      onDown: () => { focusLauncherList(); moveGameSelection(1); },
      onLeft: () => { focusLauncherList(); horizontalAction(-1); },
      onRight: () => { focusLauncherList(); horizontalAction(1); },
      onPrimary: () => { focusLauncherList(); activateCurrentAction('gamepad'); },
      onBack: () => { if (backNavigation()) focusLauncherList(); },
      onFavorite: () => { focusLauncherList(); toggleFavoriteShortcut(); },
      onSurprise: () => {
        focusLauncherList();
        if (state.discoveryMode === 'states') deleteSaveStateRow();
        else surpriseShortcut();
      },
      onSaves: () => { focusLauncherList(); showSaveStates(); },
      onPreviousView: () => { focusLauncherList(); stepDiscoveryView(-1); },
      onNextView: () => { focusLauncherList(); stepDiscoveryView(1); },
      onHealth: () => { focusLauncherList(); toggleDiscoveryView('diagnostics'); },
      onSettings: () => { focusLauncherList(); toggleDiscoveryView('settings'); },
    }).map(([name, action]) => [name, () => { window.LobbyHelpBar?.noteInputDevice('gamepad'); action(); }])),
  });
  state.gamepadNavigation.start();
}

initializeGamepadNavigation();
init();
