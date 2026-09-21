// Input: keyboard shortcuts, arrow buttons and the gamepad adapter wiring.
// All input converges on the same semantic operations. Loaded last among the
// launcher scripts because it also starts the application.

function isLauncherInputBlocked() {
  return !!(document.getElementById('splash-screen') || document.getElementById('fullscreen-prompt'));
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

function backNavigation() {
  if (!state.discoveryMode) return false;
  exitDiscoveryMode();
  return true;
}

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

  // Left/Right change the system only when focus is NOT in the search box,
  // so caret movement keeps working while typing.
  if (e.key === 'ArrowLeft' && !inSearch) { stepSystem(-1); return; }
  if (e.key === 'ArrowRight' && !inSearch) { stepSystem(1); return; }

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
    actions: {
      onUp: () => { focusLauncherList(); moveGameSelection(-1); },
      onDown: () => { focusLauncherList(); moveGameSelection(1); },
      onLeft: () => { focusLauncherList(); stepSystem(-1); },
      onRight: () => { focusLauncherList(); stepSystem(1); },
      onPrimary: () => { focusLauncherList(); activateCurrentAction('gamepad'); },
      onBack: () => { if (backNavigation()) focusLauncherList(); },
      onFavorite: () => {
        focusLauncherList();
        if ((!state.discoveryMode || state.discoveryMode === 'favorites') &&
            !el.favoriteBtn.disabled) el.favoriteBtn.click();
      },
      onSurprise: () => {
        focusLauncherList();
        if (!el.surpriseBtn.disabled) el.surpriseBtn.click();
      },
    },
  });
  state.gamepadNavigation.start();
}

initializeGamepadNavigation();
init();
