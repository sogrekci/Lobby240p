// Input: keyboard shortcuts, arrow buttons and the gamepad adapter wiring.
// All input converges on the same semantic operations; while a screen (e.g.
// SETTINGS) is open, it receives them first (screenHost.js). Loaded last
// among the launcher scripts because it also starts the application.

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

function horizontalAction(delta) {
  stepSystem(delta);
}

function backNavigation() {
  if (!state.discoveryMode) return false;
  exitDiscoveryMode();
  return true;
}

// Library views stepped through with L1/R1 or PageUp/PageDown; null is the
// normal game list.
const VIEW_CYCLE = Object.freeze([null, 'recent', 'favorites', 'most-played', 'never-played', 'forgotten']);

function stepDiscoveryView(delta) {
  if (state.systems.length === 0) return;
  const index = Math.max(0, VIEW_CYCLE.indexOf(state.discoveryMode));
  const next = VIEW_CYCLE[(index + delta + VIEW_CYCLE.length) % VIEW_CYCLE.length];
  if (next === null) exitDiscoveryMode();
  else discoveryButtons[next].click();
}

// SETTINGS (Start / M) and LIBRARY HEALTH (Select / H, a section of
// SETTINGS) open, or close when already shown.
function toggleSettingsShortcut(section = null) {
  toggleSettingsScreen(section).catch((error) => {
    console.error('SETTINGS failed:', error);
  });
}

function toggleFavoriteShortcut() {
  if ((!state.discoveryMode || state.discoveryMode === 'favorites') && !el.favoriteBtn.disabled) {
    el.favoriteBtn.click();
  }
}

// R2: search. The on-screen keyboard for the gamepad replaces this.
function openSearchKeyboard() {
  if (state.discoveryMode || isLauncherInputBlocked()) return;
  el.searchInput.focus();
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
  h: () => toggleSettingsShortcut('library-health'),
  m: () => toggleSettingsShortcut(),
  g: () => {
    toggleGameMenu().catch((error) => console.error('GAME MENU failed:', error));
  },
  l: () => { toggleSavePicker(); },
});

el.arrowLeft.addEventListener('click', () => stepSystem(-1));
el.arrowRight.addEventListener('click', () => stepSystem(1));
function handleLauncherKeydown(e) {
  // While the splash or fullscreen prompt is still in the DOM, the launcher's
  // keyboard shortcuts stay disabled; those overlays own the keyboard.
  if (isLauncherInputBlocked()) return;
  // An open screen owns every key.
  if (screenKeydown(e)) return;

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

  // Space: tap continues, holding opens the save picker (see saveViews.js).
  if (e.key === ' ' && !inSearch) {
    e.preventDefault();
    if (!e.repeat) startContinueHold();
    return;
  }

  if (e.key === '/' && !inSearch) {
    e.preventDefault();
    el.searchInput.focus();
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
  // so caret movement keeps working while typing.
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inSearch) {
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
document.addEventListener('keyup', (e) => {
  if (e.key !== ' ' || isScreenOpen() || document.activeElement === el.searchInput) return;
  // Releasing Space would click a focused button (e.g. PLAY).
  e.preventDefault?.();
  endContinueHold();
});

function initializeGamepadNavigation() {
  if (state.gamepadNavigation || !window.LobbyGamepadNavigation?.create) return;
  state.gamepadNavigation = window.LobbyGamepadNavigation.create({
    window,
    navigator: window.navigator,
    isBlocked: isLauncherInputBlocked,
    actions: Object.fromEntries(Object.entries({
      // Each action goes to an open screen first (screenCommand returns true).
      onUp: () => screenCommand('up') || (focusLauncherList(), moveGameSelection(-1)),
      onDown: () => screenCommand('down') || (focusLauncherList(), moveGameSelection(1)),
      onLeft: () => screenCommand('left') || (focusLauncherList(), horizontalAction(-1)),
      onRight: () => screenCommand('right') || (focusLauncherList(), horizontalAction(1)),
      onPrimary: () => screenCommand('primary') || (focusLauncherList(), activateCurrentAction('gamepad')),
      onBack: () => screenCommand('back') || (backNavigation() && focusLauncherList()),
      onFavorite: () => screenCommand('favorite') || (focusLauncherList(), toggleFavoriteShortcut()),
      onSurprise: () => screenCommand('delete') || (focusLauncherList(), surpriseShortcut()),
      onContinue: () => screenCommand('continue') || (focusLauncherList(), continueActiveGame()),
      onSavePicker: () => screenCommand('savePicker') || (focusLauncherList(), toggleSavePicker()),
      onContinueHoldStart: () => { if (!isScreenOpen() && state.saves.states.length > 0) showContinueHold(true); },
      onContinueHoldEnd: () => showContinueHold(false),
      onSearch: () => screenCommand('search') || (focusLauncherList(), openSearchKeyboard()),
      onPreviousView: () => screenCommand('previousSection') || (focusLauncherList(), stepDiscoveryView(-1)),
      onNextView: () => screenCommand('nextSection') || (focusLauncherList(), stepDiscoveryView(1)),
      onGameMenu: () => screenCommand('select') || (focusLauncherList(), toggleGameMenu()),
      onSettings: () => screenCommand('start') || (focusLauncherList(), toggleSettingsShortcut()),
    }).map(([name, action]) => [name, () => { window.LobbyHelpBar?.noteInputDevice('gamepad'); action(); }])),
  });
  state.gamepadNavigation.start();
}

initializeGamepadNavigation();
init();
