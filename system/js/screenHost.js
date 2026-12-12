// Screens: full views that cover the right column (the system and game
// panels), such as SETTINGS. The sidebar stays visible but dimmed and
// inactive. While a screen is open it owns the input: the keyboard handler
// and the gamepad actions (input.js) pass semantic commands to it before the
// launcher sees them, and its own DOM handles the mouse.
//
// A screen is an object { id, area, commands, keys, refresh, onClose }:
//   area      'main' (the right column, default) or 'game' (the game panel
//             only; the system panel stays)
//   liveSidebar  the sidebar stays lit (still inactive), e.g. to show search
//             results while the on-screen keyboard types
//   commands  up, down, left, right, primary, back, previousSection,
//             nextSection, level (Tab / Shift+Tab: level(±1)), delete (Del,
//             Backspace, the gamepad's X), favorite (the gamepad's Y), select
//             and start (the gamepad's Select and Start buttons)
//   keys      single letters it handles itself, e.g. { m: close }
// A command the screen does not define does nothing: nothing falls through
// to the launcher underneath.

const screenHost = { active: null };

function isScreenOpen(id = null) {
  return !!screenHost.active && (id === null || screenHost.active.id === id);
}

function openScreen(screen) {
  if (screenHost.active && screenHost.active !== screen) closeScreen();
  screenHost.active = screen;
  playUiSound('open');
  // The preview stops behind the screen (it would play unseen, with sound).
  stopPreviewMedia();
  if (document.activeElement === el.searchInput) el.searchInput.blur?.();
  el.screen.hidden = false;
  el.screen.dataset.screen = screen.id;
  el.appView?.classList.add('has-screen');
  el.appView?.classList.toggle('has-screen-game', screen.area === 'game');
  el.appView?.classList.toggle('has-screen-live', !!screen.liveSidebar);
}

function closeScreen() {
  const screen = screenHost.active;
  if (!screen) return;
  screenHost.active = null;
  playUiSound('back');
  el.screen.hidden = true;
  el.screen.replaceChildren();
  delete el.screen.dataset.screen;
  el.appView?.classList.remove('has-screen', 'has-screen-game', 'has-screen-live');
  screen.onClose?.();
  restartGamePreview();
  focusLauncherList();
}

// Draws the open screen again (after settings, installs or the input device
// changed).
function refreshActiveScreen(options = {}) {
  screenHost.active?.refresh?.(options);
}

// Runs a command on the open screen. Returns false when no screen is open.
// The sound of a command on a screen; closing and opening screens and the
// launcher's own operations sound themselves.
const SCREEN_COMMAND_SOUNDS = Object.freeze({
  up: 'move', down: 'move', left: 'move', right: 'move',
  primary: 'confirm', previousSection: 'card', nextSection: 'card', level: 'card', delete: 'back',
});

function screenCommand(command, ...args) {
  const screen = screenHost.active;
  if (!screen) return false;
  if (screen.commands?.[command]) {
    playUiSound(SCREEN_COMMAND_SOUNDS[command]);
    screen.commands[command](...args);
  }
  return true;
}

const SCREEN_KEYS = Object.freeze({
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'primary',
  Escape: 'back',
  PageUp: 'previousSection',
  PageDown: 'nextSection',
  Delete: 'delete',
  Backspace: 'delete',
});

// Commands a held key may repeat. Any other one needs a press of its own: a
// held Delete or Enter would answer "press again" itself and go on to the
// next save (code review part 4). A screen for typing (screen.typing) also
// repeats its letters and Delete. A gamepad repeats directions alone.
const SCREEN_REPEAT_COMMANDS = new Set(['up', 'down', 'left', 'right', 'previousSection', 'nextSection']);

// The keyboard while a screen is open. Returns true when a screen is open
// (the key never reaches the launcher); browser shortcuts with Ctrl, Cmd or
// Alt keep working.
function screenKeydown(event) {
  const screen = screenHost.active;
  if (!screen) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return true;
  const mayRepeat = !event.repeat || screen.typing === true;
  if (event.key === 'Tab') {
    event.preventDefault?.();
    if (!event.repeat) screenCommand('level', event.shiftKey ? -1 : 1);
    return true;
  }
  const command = SCREEN_KEYS[event.key];
  if (command) {
    event.preventDefault?.();
    if (!event.repeat || SCREEN_REPEAT_COMMANDS.has(command) || (screen.typing && command === 'delete')) screenCommand(command);
    return true;
  }
  const letter = event.key.length === 1 ? event.key.toLowerCase() : null;
  if (letter && screen.keys?.[letter]) {
    event.preventDefault?.();
    if (mayRepeat) screen.keys[letter]();
  }
  return true;
}

// Releasing Space clicks the focused button in browsers; on a screen that
// would run whatever row or tab the mouse last touched.
document.addEventListener('keyup', (event) => {
  if (screenHost.active && event.key === ' ') event.preventDefault?.();
});
