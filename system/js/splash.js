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

// Fullscreen prompt: a translucent overlay above the splash. When "Never
// Lecture Me Again!" is checked the choice is stored in localStorage and the
// prompt is not shown again. Keyboard-usable: Up/Down switch between the
// buttons and Enter activates the selected one (the checkbox is deliberately
// unreachable by keyboard: tabindex="-1" and this custom navigation skips it).
(function initFullscreenPrompt() {
  const STORAGE_KEY = 'lobby240p_skip_fullscreen_prompt';
  const overlay = document.getElementById('fullscreen-prompt');
  if (!overlay) return;

  let skipSaved = false;
  try { skipSaved = localStorage.getItem(STORAGE_KEY) === 'true'; } catch (e) {}
  if (skipSaved) {
    overlay.remove();
    document.getElementById('splash-screen')?.focus({ preventScroll: true });
    return;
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
  updateSelection(); // the big button is selected by default

  function dismiss() {
    if (checkbox.checked) {
      try { localStorage.setItem(STORAGE_KEY, 'true'); } catch (e) {}
    }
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
    if (!document.body.contains(overlay)) return; // already dismissed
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
