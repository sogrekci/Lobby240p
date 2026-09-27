// Help bar: a thin strip at the bottom of the window listing the controls of
// the current screen (start screen, launcher, views, SETTINGS, game, exit
// dialog), with keyboard or gamepad names depending on the last input used.
// ui.helpBar=false hides it. The context is derived from the DOM and state,
// so no screen has to report its changes: a cheap timer re-checks it and the
// DOM is only touched when the text changes.

const HELP_BAR_REFRESH_MS = 250;

const HELP_BAR_TEXT = Object.freeze({
  prompt: {
    keyboard: [['↑↓', 'CHOOSE'], ['ENTER', 'CONFIRM']],
    gamepad: [['↑↓', 'CHOOSE'], ['A', 'CONFIRM']],
  },
  splash: {
    keyboard: [['ENTER', 'START']],
    gamepad: [['A', 'START']],
  },
  launcher: {
    keyboard: [['↑↓', 'GAME'], ['←→', 'SYSTEM'], ['ENTER', 'PLAY'], ['SPACE', 'CONTINUE', 'saves'], ['HOLD SPACE', 'SAVES', 'saves'],
      ['F', 'FAVORITE'], ['R', 'SURPRISE'], ['PGUP/PGDN', 'VIEWS'], ['G', 'GAME MENU'], ['/', 'SEARCH'], ['M', 'SETTINGS']],
    gamepad: [['↑↓', 'GAME'], ['←→', 'SYSTEM'], ['A', 'PLAY'], ['L2', 'CONTINUE', 'saves'], ['HOLD L2', 'SAVES', 'saves'],
      ['Y', 'FAVORITE'], ['X', 'SURPRISE'], ['L1/R1', 'VIEWS'], ['SELECT', 'GAME MENU'], ['R2', 'SEARCH'], ['START', 'SETTINGS']],
  },
  view: {
    keyboard: [['↑↓', 'SELECT'], ['ENTER', 'GO'], ['PGUP/PGDN', 'VIEWS'], ['ESC', 'BACK']],
    gamepad: [['↑↓', 'SELECT'], ['A', 'GO'], ['L1/R1', 'VIEWS'], ['B', 'BACK']],
  },
  health: {
    keyboard: [['↑↓', 'SCROLL'], ['ENTER', 'ALL SYSTEMS BIOS'], ['PGUP/PGDN', 'SECTION'], ['H', 'CLOSE'], ['ESC', 'BACK']],
    gamepad: [['↑↓', 'SCROLL'], ['A', 'ALL SYSTEMS BIOS'], ['L1/R1', 'SECTION'], ['B', 'BACK']],
  },
  'save-picker': {
    keyboard: [['←→↑↓', 'SELECT'], ['ENTER', 'START FROM SAVE'], ['DEL', 'DELETE'], ['L', 'CLOSE'], ['ESC', 'BACK']],
    gamepad: [['D-PAD', 'SELECT'], ['A', 'START FROM SAVE'], ['X', 'DELETE'], ['SELECT', 'CLOSE'], ['B', 'BACK']],
  },
  'game-menu': {
    keyboard: [['↑↓←→', 'SELECT'], ['ENTER', 'START / CHANGE'], ['DEL', 'DELETE'], ['PGUP/PGDN', 'SECTION'], ['F', 'FAVORITE'], ['ESC', 'CLOSE']],
    gamepad: [['D-PAD', 'SELECT'], ['A', 'START / CHANGE'], ['X', 'DELETE'], ['L1/R1', 'SECTION'], ['Y', 'FAVORITE'], ['B SELECT', 'CLOSE']],
  },
  settings: {
    keyboard: [['↑↓', 'SELECT'], ['←→ ENTER', 'CHANGE'], ['PGUP/PGDN', 'SECTION'], ['TAB', 'LEVEL'], ['ESC', 'BACK']],
    gamepad: [['↑↓', 'SELECT'], ['←→ A', 'CHANGE'], ['L1/R1', 'SECTION'], ['SELECT', 'LEVEL'], ['B', 'BACK']],
  },
  player: {
    keyboard: [['ESC', 'HOLD TO EXIT GAME']],
    gamepad: [['SELECT+START', 'HOLD TO EXIT GAME']],
  },
  dialog: {
    keyboard: [['←→', 'CHOOSE'], ['ENTER', 'CONFIRM'], ['ESC', 'CANCEL']],
    gamepad: [['D-PAD', 'CHOOSE'], ['A', 'CONFIRM'], ['B', 'CANCEL']],
  },
});

const helpBar = {
  element: document.getElementById('help-bar'),
  device: 'keyboard',
  rendered: '',
};

function noteInputDevice(device) {
  if (device !== 'keyboard' && device !== 'gamepad') return;
  if (helpBar.device === device) return;
  helpBar.device = device;
  // Screens name the keys of the device in use.
  refreshActiveScreen();
}

function currentInputDevice() {
  return helpBar.device;
}

function helpBarContext() {
  const prompt = document.getElementById('fullscreen-prompt');
  if (prompt && !prompt.classList.contains('pending')) return 'prompt';
  if (document.getElementById('splash-screen')) return 'splash';
  if (isInlinePlayerActive()) {
    if (playerSession.dialogOpen) return 'dialog';
    // In fullscreen (or the window-filling fallback) the game gets every pixel.
    return isPlayerFullscreen() ? null : 'player';
  }
  if (isScreenOpen('settings')) return currentSettingsSection()?.report ? 'health' : 'settings';
  if (isScreenOpen('game-menu')) return 'game-menu';
  if (isScreenOpen('save-picker')) return 'save-picker';
  if (state.discoveryMode) return 'view';
  return 'launcher';
}

function helpBarEnabled() {
  return !state.settings.loaded || effectiveSetting('ui.helpBar') !== false;
}

function renderHelpBar() {
  if (!helpBar.element) return;
  const context = helpBarEnabled() ? helpBarContext() : null;
  // CONTINUE and SAVES show only for a game that has saves.
  const hasSaves = state.saves.states.length > 0;
  const items = (context ? HELP_BAR_TEXT[context][helpBar.device] : [])
    .filter(([, , needs]) => needs !== 'saves' || hasSaves);
  const key = `${context}|${helpBar.device}|${hasSaves}`;
  if (key === helpBar.rendered) return;
  helpBar.rendered = key;

  const fragment = document.createDocumentFragment();
  for (const [keys, action] of items) {
    const item = document.createElement('span');
    item.className = 'help-bar-item';
    // Each key is its own label ("HOLD SPACE" and "HOLD L2" are one); gamepad
    // face buttons are drawn as badges (the pixel font has no circled letters).
    for (const key of keys.split(/ (?!(?:SPACE|L2)$)/)) {
      const keyLabel = document.createElement('b');
      keyLabel.textContent = key;
      if (helpBar.device === 'gamepad' && /^[ABXY]$/.test(key)) keyLabel.className = 'help-bar-button';
      item.append(keyLabel, ' ');
    }
    item.append(action);
    fragment.append(item);
  }
  helpBar.element.replaceChildren(fragment);
  helpBar.element.hidden = items.length === 0;
  document.body.classList.toggle('has-help-bar', helpBarEnabled());
}

window.LobbyHelpBar = Object.freeze({ noteInputDevice, refresh: renderHelpBar });
document.addEventListener('keydown', () => noteInputDevice('keyboard'), true);
if (helpBar.element) {
  setInterval(renderHelpBar, HELP_BAR_REFRESH_MS);
  renderHelpBar();
}
