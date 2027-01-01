// Entry splash screen: disappears on click and reveals the launcher beneath
// it. Independent of the launcher scripts but for a
// device's own settings (deviceView.js).

document.getElementById('splash-screen').addEventListener('click', function onSplashClick() {
  const splash = document.getElementById('splash-screen');
  splash.classList.add('hidden');
  splash.removeEventListener('click', onSplashClick);
  setTimeout(() => {
    splash.remove();
    window.dispatchEvent(new Event('lobby:entered'));
  }, 450); // after the fade, remove it from the DOM and start the preview lifecycle
});

// Fullscreen prompt: a translucent overlay above the splash, controlled by the
// ui.fullscreenPrompt setting (settings/lobby240p.conf). Checking "Never
// Lecture Me Again!" saves that setting as false. The overlay stays hidden
// ("pending", in index.html already: this script runs last) until the setting
// is known; if the server cannot be asked, a localStorage cache of the last
// known value is used. Keyboard and gamepad:
// Up/Down walk the two buttons and the checkbox, Enter / A activates the
// selected one (on the checkbox: ticks or clears it).
(function initFullscreenPrompt() {
  const CACHE_KEY = 'lobby240p_skip_fullscreen_prompt';
  const overlay = document.getElementById('fullscreen-prompt');
  if (!overlay) return;

  function cachedPromptEnabled() {
    try { return localStorage.getItem(CACHE_KEY) !== 'true'; } catch (e) { return true; }
  }

  async function promptEnabled() {
    try {
      const response = await fetch('/api/settings');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value = (await response.json())?.global?.['ui.fullscreenPrompt']?.value;
      // A device's own choice comes first (deviceView.js); the cache has it too.
      if (isDevicePage()) return deviceChanges().find((change) => change.key === 'ui.fullscreenPrompt')?.value ?? value ?? true;
      if (typeof value === 'boolean') return value;
    } catch (e) {
      // Fall back to the cached preference.
    }
    return cachedPromptEnabled();
  }

  function removeOverlay() {
    overlay.remove();
    document.getElementById('splash-screen')?.focus({ preventScroll: true });
  }

  function saveNeverAgain() {
    try { localStorage.setItem(CACHE_KEY, 'true'); } catch (e) {}
    if (isDevicePage()) {
      saveDeviceSetting({ level: 'global', systemId: null, gamePath: null }, 'ui.fullscreenPrompt', false);
      return;
    }
    fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: [{ level: 'global', key: 'ui.fullscreenPrompt', value: false }] }),
    }).catch(() => {});
  }

  const checkbox = document.getElementById('fs-dont-ask-checkbox');
  const goBtn = document.getElementById('fs-go-fullscreen');
  const skipBtn = document.getElementById('fs-skip');
  const dontAsk = checkbox.closest('.fs-dont-ask') || checkbox;
  const items = [goBtn, skipBtn, dontAsk];
  let selectedIndex = 0;

  function updateSelection() {
    items.forEach((item, i) => item.classList.toggle('selected', i === selectedIndex));
    (selectedIndex === 2 ? checkbox : items[selectedIndex]).focus({ preventScroll: true });
  }

  function moveSelection(delta) {
    selectedIndex = (selectedIndex + delta + items.length) % items.length;
    updateSelection();
  }

  // Enter / A on an item: a button runs, the checkbox toggles.
  function activateSelection() {
    if (selectedIndex === 2) {
      checkbox.checked = !checkbox.checked;
      return;
    }
    items[selectedIndex].click();
  }

  // Fullscreen through the API, or the browser's own fullscreen (F11,
  // green button / Ctrl+Cmd+F), which the Fullscreen API does not report.
  // Measured in Safari 26 on a notched MacBook: native fullscreen keeps the
  // toolbar and leaves the notch strip, so the window is the full screen
  // width and 39 px short of its height; a maximized window with the menu bar
  // and Dock is ~120 px short. A window within FULLSCREEN_HEIGHT_TOLERANCE of
  // the screen height counts as fullscreen (a maximized window with a hidden
  // Dock may too; the prompt is only a suggestion).
  const FULLSCREEN_HEIGHT_TOLERANCE = 48;
  function alreadyFullscreen() {
    if (document.fullscreenElement) return true;
    try {
      if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
    } catch (e) {}
    return window.outerWidth >= screen.width &&
      window.outerHeight >= screen.height - FULLSCREEN_HEIGHT_TOLERANCE;
  }

  promptEnabled().then((enabled) => {
    // If the user already entered the launcher while the setting was loading,
    // the prompt is no longer relevant.
    if (!enabled || !document.getElementById('splash-screen') || alreadyFullscreen()) {
      removeOverlay();
      return;
    }
    overlay.classList.remove('pending');
    updateSelection(); // the big button is selected by default
  });

  function dismiss() {
    if (checkbox.checked) saveNeverAgain();
    overlay.classList.add('hidden');
    setTimeout(() => {
      overlay.remove();
      document.getElementById('splash-screen')?.focus({ preventScroll: true });
    }, 350);
  }

  // stopPropagation: these buttons must not trigger the splash screen's own
  // click (entering the app) underneath; they only close this overlay.
  goBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.documentElement.requestFullscreen().catch(() => {});
    dismiss();
  });

  // Browsers do not treat a gamepad press as user activation, so gamepad A on
  // GO FULLSCREEN cannot switch to fullscreen. The first press explains the
  // alternatives; a second A continues without fullscreen.
  const gamepadNote = document.getElementById('fs-gamepad-note');
  function activateFromGamepad() {
    if (selectedIndex === 0 && gamepadNote.hidden) {
      gamepadNote.hidden = false;
      return;
    }
    if (selectedIndex === 0) {
      skipBtn.click();
      return;
    }
    activateSelection();
  }

  window.LobbyStartScreen = Object.freeze({
    promptActive: () => document.body.contains(overlay) && !overlay.classList.contains('pending') &&
      !overlay.classList.contains('hidden'),
    move: (delta = 1) => moveSelection(delta),
    activate: activateFromGamepad,
  });

  // Going fullscreen with the browser while the question is shown answers it.
  window.addEventListener('resize', () => {
    if (document.body.contains(overlay) && !overlay.classList.contains('pending') &&
        !overlay.classList.contains('hidden') && alreadyFullscreen()) dismiss();
  });

  skipBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });

  document.addEventListener('keydown', (e) => {
    // Not shown yet, or already dismissed.
    if (!document.body.contains(overlay) || overlay.classList.contains('pending')) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(e.key === 'ArrowUp' ? -1 : 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activateSelection();
    }
  });
})();

// While the splash is visible, Enter or Space enters the app just like a
// click. If the fullscreen prompt is still on screen it takes priority (the
// listener above owns the keyboard until the overlay is dismissed).
document.addEventListener('keydown', (e) => {
  const prompt = document.getElementById('fullscreen-prompt');
  const splash = document.getElementById('splash-screen');
  if (prompt || !splash) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    splash.click();
  }
});

// Gamepad on the start screen (the launcher's own gamepad navigation is
// blocked until the splash is gone): D-pad/stick Up/Down choose in the
// fullscreen prompt, A confirms; A or Start enters. Polling stops once the
// splash is removed.
(function startScreenGamepad() {
  if (typeof navigator.getGamepads !== 'function') return;
  let previous = null; // null until the pad was seen once: a held button does not count
  function poll() {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;
    // OPEN IN ANOTHER TAB OR BROWSER (launcher.js) owns the pad meanwhile.
    if (document.getElementById('other-tab-notice')) {
      previous = null;
      requestAnimationFrame(poll);
      return;
    }
    const pad = [...(navigator.getGamepads() || [])].find((candidate) => candidate && candidate.mapping === 'standard');
    if (pad) {
      // The D-pad or either stick (an arcade stick on DP, LS or RS).
      const axis = Number(pad.axes?.[1]) || 0;
      const rightAxis = Number(pad.axes?.[3]) || 0;
      const current = {
        a: pad.buttons[0]?.pressed === true,
        start: pad.buttons[9]?.pressed === true,
        up: pad.buttons[12]?.pressed === true || axis <= -0.55 || rightAxis <= -0.55,
        down: pad.buttons[13]?.pressed === true || axis >= 0.55 || rightAxis >= 0.55,
      };
      if (previous) {
        const edge = (name) => current[name] && !previous[name];
        if (edge('a') || edge('start') || edge('up') || edge('down')) window.LobbyHelpBar?.noteInputDevice('gamepad');
        const prompt = window.LobbyStartScreen;
        if (prompt?.promptActive()) {
          if (edge('up')) prompt.move(-1);
          if (edge('down')) prompt.move(1);
          if (edge('a')) prompt.activate();
        } else if ((edge('a') || edge('start')) && !document.getElementById('fullscreen-prompt')) {
          splash.click();
        }
      }
      previous = current;
    }
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
}());
