// Entry splash screen: disappears on click and reveals the launcher beneath
// it. Deliberately independent of the launcher scripts.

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
// ("pending") until the setting is known; if the server cannot be asked, a
// localStorage cache of the last known value is used. Keyboard-usable: Up/Down
// switch between the buttons and Enter activates the selected one (the
// checkbox is deliberately unreachable by keyboard: tabindex="-1" and this
// custom navigation skips it).
(function initFullscreenPrompt() {
  const CACHE_KEY = 'lobby240p_skip_fullscreen_prompt';
  const overlay = document.getElementById('fullscreen-prompt');
  if (!overlay) return;
  overlay.classList.add('pending');

  function cachedPromptEnabled() {
    try { return localStorage.getItem(CACHE_KEY) !== 'true'; } catch (e) { return true; }
  }

  async function promptEnabled() {
    try {
      const response = await fetch('/api/settings');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value = (await response.json())?.global?.['ui.fullscreenPrompt']?.value;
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
    fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: [{ level: 'global', key: 'ui.fullscreenPrompt', value: false }] }),
    }).catch(() => {});
  }

  const checkbox = document.getElementById('fs-dont-ask-checkbox');
  const goBtn = document.getElementById('fs-go-fullscreen');
  const skipBtn = document.getElementById('fs-skip');
  const buttons = [goBtn, skipBtn];
  let selectedIndex = 0;

  function updateSelection() {
    buttons.forEach((btn, i) => btn.classList.toggle('selected', i === selectedIndex));
    buttons[selectedIndex].focus({ preventScroll: true });
  }

  promptEnabled().then((enabled) => {
    // If the user already entered the launcher while the setting was loading,
    // the prompt is no longer relevant.
    if (!enabled || !document.getElementById('splash-screen')) {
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

  skipBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });

  document.addEventListener('keydown', (e) => {
    // Not shown yet, or already dismissed.
    if (!document.body.contains(overlay) || overlay.classList.contains('pending')) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = selectedIndex === 0 ? 1 : 0; // only two options, so toggling is enough
      updateSelection();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      buttons[selectedIndex].click();
    }
  });
})();

// While the splash is visible, Enter enters the app just like a click.
// If the fullscreen prompt is still on screen it takes priority (the listener
// above owns the keyboard until the overlay is dismissed).
document.addEventListener('keydown', (e) => {
  const prompt = document.getElementById('fullscreen-prompt');
  const splash = document.getElementById('splash-screen');
  if (prompt || !splash) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    splash.click();
  }
});
