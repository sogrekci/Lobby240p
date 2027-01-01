// Input: keyboard shortcuts, arrow buttons and the gamepad adapter wiring.
// All input converges on the same semantic operations; while a screen (e.g.
// SETTINGS) is open, it receives them first (screenHost.js). Loaded last
// among the launcher scripts because it also starts the application.

function isLauncherInputBlocked() {
  return isInlinePlayerActive() || !tabGuard.isActive() ||
    !!(document.getElementById('splash-screen') || document.getElementById('fullscreen-prompt'));
}

function focusLauncherList() {
  if (document.activeElement === el.searchInput) el.searchInput.blur?.();
  el.sidebarList.focus?.({ preventScroll: true });
}

function activateCurrentAction(source = 'keyboard') {
  if (isLauncherInputBlocked()) return;
  // The card of a folder that is not there: Enter / A looks again.
  if (isGoneCard(state.systems[state.currentIndex])) {
    lookAgain();
    return;
  }
  // A search that found nothing here: Enter / A runs it on ALL GAMES.
  if (!state.activeGame) {
    searchAllGames();
    return;
  }
  if (el.playBtn.disabled) {
    playUiSound('bonk');
    return;
  }
  state.activationSource = source;
  try {
    el.playBtn.click();
  } finally {
    state.activationSource = null;
  }
}

// ← → page a list, or move within a grid (listView.js); ↑ ↓ move a row of
// it. At the grid's edges nothing moves. The system changes with L1/R1 ·
// PgUp/PgDn · , . everywhere (Phase 7.5b).
function horizontalAction(delta) {
  if (state.gridColumns) {
    moveGameSelection(delta);
    return;
  }
  pageGameList(delta);
}

// L1/R1 · PgUp/PgDn · , .: the previous / next system, in a list and in a
// grid alike.
function systemAction(delta) {
  stepSystem(delta);
}

function verticalAction(delta) {
  const columns = state.gridColumns;
  if (!columns) {
    moveGameSelection(delta);
    return;
  }
  const index = state.filteredGames.indexOf(state.activeGame);
  const target = index + delta * columns;
  if (index < 0 || target < 0 || target >= state.filteredGames.length) return;
  moveGameSelection(target - index);
}

// SETTINGS (Start / M) and LIBRARY HEALTH (Select / H, a section of
// SETTINGS) open, or close when already shown.
function toggleSettingsShortcut(section = null) {
  toggleSettingsScreen(section).catch((error) => {
    console.error('SETTINGS failed:', error);
  });
}

// Esc outside the search box, the gamepad's B: clears a search. False when
// there is none.
function clearSearchShortcut() {
  if (!el.searchInput.value) return false;
  el.searchInput.value = '';
  applySearch('');
  playUiSound('back');
  return true;
}

// The gamepad's B: clears a search, or opens the system picker.
function backShortcut() {
  if (!clearSearchShortcut()) openSystemPicker();
}

function toggleFavoriteShortcut() {
  if (!el.favoriteBtn.disabled) el.favoriteBtn.click();
}

function surpriseShortcut() {
  if (state.systems.length > 0) surpriseAction();
}

// Letter shortcuts avoid the keys games commonly use (A S D Z X C, arrows,
// Enter). They are ignored while typing in search and with Ctrl/Cmd/Alt, so
// browser shortcuts such as Cmd+R keep working.
const LAUNCHER_KEY_SHORTCUTS = Object.freeze({
  PageUp: () => systemAction(-1),
  PageDown: () => systemAction(1),
  // A Mac keyboard has no PgUp/PgDn without Fn.
  ',': () => systemAction(-1),
  '.': () => systemAction(1),
  b: () => openSystemPicker(),
  f: toggleFavoriteShortcut,
  r: surpriseShortcut,
  h: () => toggleSettingsShortcut('library-health'),
  t: () => toggleSettingsShortcut('statistics'),
  m: () => toggleSettingsShortcut(),
  g: () => {
    toggleGameMenu().catch((error) => console.error('GAME MENU failed:', error));
  },
  o: () => {
    toggleGameMenu('list').catch((error) => console.error('LIST failed:', error));
  },
  l: () => { toggleSavePicker(); },
});
// The shortcuts a held key repeats. Any other one, Enter and Escape need a
// press of their own: the key that closed a screen (Enter or B in the system
// picker) may still be held and would act here too.
const LAUNCHER_REPEAT_KEYS = new Set(['PageUp', 'PageDown', ',', '.']);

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
    if (e.repeat) { e.preventDefault(); return; }
    // Outside the search box Esc clears a search (and leaves the grid).
    if (!inSearch && el.searchInput.value) {
      e.preventDefault();
      clearSearchShortcut();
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

  // Shift+letter: A–Z jump (plain letters are the shortcuts).
  if (e.shiftKey && !inSearch && !e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z]$/i.test(e.key)) {
    e.preventDefault();
    focusLauncherList();
    jumpToLetter(e.key);
    return;
  }

  const shortcut = LAUNCHER_KEY_SHORTCUTS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (shortcut && !inSearch && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    if (e.repeat && !LAUNCHER_REPEAT_KEYS.has(e.key)) return;
    focusLauncherList();
    shortcut();
    return;
  }

  // Left/Right change the system only when focus is NOT in the search box,
  // so caret movement keeps working while typing. A search grid takes them
  // even there: the box keeps the focus while its results show as tiles.
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (!inSearch || state.gridColumns)) {
    if (inSearch) e.preventDefault();
    horizontalAction(e.key === 'ArrowLeft' ? -1 : 1);
    return;
  }

  if (e.key === 'ArrowUp') { e.preventDefault(); heldVerticalAction(-1, !!e.repeat); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); heldVerticalAction(1, !!e.repeat); return; }
  // Home / End: the first / last game (not while typing: the caret's keys).
  if ((e.key === 'Home' || e.key === 'End') && !inSearch) {
    e.preventDefault();
    focusLauncherList();
    selectGameAt(e.key === 'Home' ? 0 : state.filteredGames.length - 1, e.key === 'Home');
    return;
  }

  // Held, it would also click a focused button again and again.
  if (e.key === 'Enter' && e.repeat) {
    e.preventDefault();
    return;
  }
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
      onUp: (event) => screenCommand('up') || (focusLauncherList(), heldVerticalAction(-1, !!event?.repeat)),
      onDown: (event) => screenCommand('down') || (focusLauncherList(), heldVerticalAction(1, !!event?.repeat)),
      onLeft: () => screenCommand('left') || (focusLauncherList(), horizontalAction(-1)),
      onRight: () => screenCommand('right') || (focusLauncherList(), horizontalAction(1)),
      onPrimary: () => screenCommand('primary') || (focusLauncherList(), activateCurrentAction('gamepad')),
      onBack: () => screenCommand('back') || (focusLauncherList(), backShortcut()),
      onFavorite: () => screenCommand('favorite') || (focusLauncherList(), toggleFavoriteShortcut()),
      onSurprise: () => screenCommand('delete') || (focusLauncherList(), surpriseShortcut()),
      onContinue: () => screenCommand('continue') || (focusLauncherList(), continueActiveGame()),
      onSavePicker: () => screenCommand('savePicker') || (focusLauncherList(), toggleSavePicker()),
      onContinueHoldStart: () => { if (!isScreenOpen() && state.saves.states.length > 0) showContinueHold(true); },
      onContinueHoldEnd: () => showContinueHold(false),
      onSearch: () => screenCommand('search') || (focusLauncherList(), openSearchKeyboard()),
      onPreviousView: () => screenCommand('previousSection') || (focusLauncherList(), systemAction(-1)),
      onNextView: () => screenCommand('nextSection') || (focusLauncherList(), systemAction(1)),
      onGameMenu: () => screenCommand('select') || (focusLauncherList(), toggleGameMenu()),
      onSettings: () => screenCommand('start') || (focusLauncherList(), toggleSettingsShortcut()),
    }).map(([name, action]) => [name, (...args) => { window.LobbyHelpBar?.noteInputDevice('gamepad'); noteAttractInput(); action(...args); }])),
  });
  state.gamepadNavigation.start();
}

initializeGamepadNavigation();
init();
