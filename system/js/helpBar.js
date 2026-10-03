// Help bar: a thin strip at the bottom of the window listing the controls of
// the current screen (start screen, launcher, screens, game, pause menu), with keyboard or gamepad names depending on the last input used.
// Items that do something are buttons for the mouse (direction hints are
// not), so every function stays reachable without a keyboard or gamepad.
// ui.helpBar=false hides it. The context is derived from the DOM and state,
// so no screen has to report its changes: a cheap timer re-checks it and the
// DOM is only touched when the text changes.

const HELP_BAR_REFRESH_MS = 250;

// An item: [keys, label, options]; options.action names HELP_BAR_ACTIONS,
// options.saves shows it only for a game with saves.
const HELP_BAR_TEXT = Object.freeze({
  prompt: {
    keyboard: [['↑↓', 'CHOOSE'], ['ENTER', 'CONFIRM']],
    gamepad: [['↑↓', 'CHOOSE'], ['A', 'CONFIRM']],
  },
  splash: {
    keyboard: [['ENTER', 'BEGIN']],
    gamepad: [['A / START', 'BEGIN']],
  },
  launcher: {
    keyboard: [['↑↓', 'GAME'], ['←→', 'PAGE'], ['PGUP/PGDN , .', 'SYSTEM', { action: 'nextSystem' }], ['ENTER', 'PLAY', { action: 'play' }],
      ['SPACE', 'CONTINUE', { action: 'continue', saves: true }], ['HOLD SPACE', 'SAVES', { action: 'saves', saves: true }],
      ['F', 'FAVORITE', { action: 'favorite' }], ['R', 'SURPRISE', { action: 'surprise' }],
      ['G', 'GAME MENU', { action: 'gameMenu' }], ['O', 'LIST', { action: 'list' }], ['/', 'SEARCH', { action: 'search' }],
      ['T', 'STATISTICS', { action: 'statistics' }], ['M', 'SETTINGS', { action: 'settings' }]],
    gamepad: [['↑↓', 'GAME'], ['←→', 'PAGE'], ['L1/R1', 'SYSTEM', { action: 'nextSystem' }], ['A', 'PLAY', { action: 'play' }],
      ['L2', 'CONTINUE', { action: 'continue', saves: true }], ['HOLD L2', 'SAVES', { action: 'saves', saves: true }],
      ['Y', 'FAVORITE', { action: 'favorite' }], ['X', 'SURPRISE', { action: 'surprise' }],
      ['SELECT', 'GAME MENU', { action: 'gameMenu' }], ['R2', 'SEARCH', { action: 'search' }], ['START', 'SETTINGS', { action: 'settings' }]],
  },
  // A grid view: the arrows move in it; L1/R1 · PgUp/PgDn · , . change the
  // system, as in a list.
  grid: {
    keyboard: [['↑↓←→', 'GAME'], ['PGUP/PGDN , .', 'SYSTEM', { action: 'nextSystem' }], ['ENTER', 'PLAY', { action: 'play' }],
      ['SPACE', 'CONTINUE', { action: 'continue', saves: true }], ['HOLD SPACE', 'SAVES', { action: 'saves', saves: true }],
      ['F', 'FAVORITE', { action: 'favorite' }], ['R', 'SURPRISE', { action: 'surprise' }],
      ['G', 'GAME MENU', { action: 'gameMenu' }], ['O', 'LIST', { action: 'list' }], ['/', 'SEARCH', { action: 'search' }],
      ['T', 'STATISTICS', { action: 'statistics' }], ['M', 'SETTINGS', { action: 'settings' }]],
    gamepad: [['D-PAD', 'GAME'], ['L1/R1', 'SYSTEM', { action: 'nextSystem' }], ['A', 'PLAY', { action: 'play' }],
      ['L2', 'CONTINUE', { action: 'continue', saves: true }], ['HOLD L2', 'SAVES', { action: 'saves', saves: true }],
      ['Y', 'FAVORITE', { action: 'favorite' }], ['X', 'SURPRISE', { action: 'surprise' }],
      ['SELECT', 'GAME MENU', { action: 'gameMenu' }], ['R2', 'SEARCH', { action: 'search' }], ['START', 'SETTINGS', { action: 'settings' }]],
  },
  // The search grid: the arrows move in it; Esc / B clear the search.
  'search-grid': {
    keyboard: [['↑↓←→', 'GAME'], ['ENTER', 'PLAY', { action: 'play' }],
      ['SPACE', 'CONTINUE', { action: 'continue', saves: true }], ['F', 'FAVORITE', { action: 'favorite' }],
      ['G', 'GAME MENU', { action: 'gameMenu' }], ['ESC', 'CLEAR SEARCH', { action: 'clearSearch' }]],
    gamepad: [['D-PAD', 'GAME'], ['A', 'PLAY', { action: 'play' }],
      ['L2', 'CONTINUE', { action: 'continue', saves: true }], ['Y', 'FAVORITE', { action: 'favorite' }],
      ['SELECT', 'GAME MENU', { action: 'gameMenu' }], ['B', 'CLEAR SEARCH', { action: 'clearSearch' }]],
  },
  health: {
    keyboard: [['↑↓', 'SCROLL'], ['ENTER', 'ALL SYSTEMS BIOS', { action: 'primary' }], ['PGUP/PGDN', 'SECTION', { action: 'section' }],
      ['H', 'CLOSE', { action: 'back' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['↑↓', 'SCROLL'], ['A', 'ALL SYSTEMS BIOS', { action: 'primary' }], ['L1/R1', 'SECTION', { action: 'section' }], ['B', 'BACK', { action: 'back' }]],
  },
  statistics: {
    keyboard: [['↑↓', 'SCROLL'], ['PGUP/PGDN', 'SECTION', { action: 'section' }], ['T', 'CLOSE', { action: 'back' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['↑↓', 'SCROLL'], ['L1/R1', 'SECTION', { action: 'section' }], ['B', 'BACK', { action: 'back' }]],
  },
  choice: {
    keyboard: [['↑↓', 'CHOOSE'], ['ENTER', 'CONFIRM', { action: 'primary' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['D-PAD', 'CHOOSE'], ['A', 'CONFIRM', { action: 'primary' }], ['B', 'BACK', { action: 'back' }]],
  },
  'save-picker': {
    keyboard: [['←→↑↓', 'SELECT'], ['ENTER', 'START FROM SAVE', { action: 'primary' }], ['DEL', 'DELETE', { action: 'delete' }],
      ['L', 'CLOSE', { action: 'back' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['D-PAD', 'SELECT'], ['A', 'START FROM SAVE', { action: 'primary' }], ['X', 'DELETE', { action: 'delete' }],
      ['SELECT', 'CLOSE', { action: 'back' }], ['B', 'BACK', { action: 'back' }]],
  },
  'game-menu': {
    keyboard: [['↑↓←→', 'SELECT'], ['ENTER', 'START / CHANGE', { action: 'primary' }], ['DEL', 'DELETE', { action: 'delete' }],
      ['PGUP/PGDN', 'SECTION', { action: 'section' }], ['F', 'FAVORITE', { action: 'favorite' }], ['ESC', 'CLOSE', { action: 'back' }]],
    gamepad: [['D-PAD', 'SELECT'], ['A', 'START / CHANGE', { action: 'primary' }], ['X', 'DELETE', { action: 'delete' }],
      ['L1/R1', 'SECTION', { action: 'section' }], ['Y', 'FAVORITE', { action: 'favorite' }], ['B SELECT', 'CLOSE', { action: 'back' }]],
  },
  settings: {
    keyboard: [['↑↓', 'SELECT'], ['←→ ENTER', 'CHANGE', { action: 'primary' }], ['PGUP/PGDN', 'SECTION', { action: 'section' }],
      ['TAB', 'LEVEL', { action: 'level' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['↑↓', 'SELECT'], ['←→ A', 'CHANGE', { action: 'primary' }], ['L1/R1', 'SECTION', { action: 'section' }],
      ['SELECT', 'LEVEL', { action: 'level' }], ['B', 'BACK', { action: 'back' }]],
  },
  'search-keyboard': {
    keyboard: [['A-Z 0-9', 'TYPE'], ['BACKSPACE', 'DELETE', { action: 'delete' }], ['ESC', 'DONE', { action: 'back' }]],
    gamepad: [['D-PAD', 'KEY'], ['A', 'TYPE', { action: 'primary' }], ['X', 'DELETE', { action: 'delete' }],
      ['Y', 'SPACE', { action: 'favorite' }], ['B R2', 'DONE', { action: 'back' }]],
  },
  player: {
    keyboard: [['ESC', 'HOLD TO EXIT GAME', { action: 'exit' }]],
    gamepad: [['SELECT+START', 'HOLD TO EXIT GAME', { action: 'exit' }]],
  },
  pause: {
    keyboard: [['↑↓←→', 'CHOOSE'], ['ENTER', 'CONFIRM', { action: 'confirm' }], ['ESC', 'RESUME', { action: 'cancel' }]],
    gamepad: [['D-PAD', 'CHOOSE'], ['A', 'CONFIRM', { action: 'confirm' }], ['B', 'RESUME', { action: 'cancel' }]],
  },
});

// What a click on a help bar item does: the same operation as its keys.
const HELP_BAR_ACTIONS = Object.freeze({
  play: () => { if (!el.playBtn.disabled) el.playBtn.click(); },
  continue: () => continueActiveGame(),
  saves: () => toggleSavePicker(),
  favorite: () => screenCommand('favorite') || toggleFavoriteShortcut(),
  surprise: () => surpriseShortcut(),
  gameMenu: () => toggleGameMenu(),
  list: () => toggleGameMenu('list'),
  // The search box for mouse and keyboard, the on-screen keyboard after
  // gamepad input.
  search: () => (helpBar.device === 'gamepad' ? openSearchKeyboard() : el.searchInput.focus()),
  settings: () => toggleSettingsShortcut(),
  statistics: () => toggleSettingsShortcut('statistics'),
  clearSearch: () => clearSearchShortcut(),
  nextSystem: () => stepSystem(1),
  back: () => screenCommand('back'),
  primary: () => screenCommand('primary'),
  section: () => screenCommand('nextSection'),
  level: () => screenCommand('level', 1),
  delete: () => screenCommand('delete'),
  exit: () => requestPlayerExit(),
  confirm: () => activatePlayerDialogSelection(),
  cancel: () => closePlayerDialog(),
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
    if (playerSession.dialogOpen) return 'pause';
    // In fullscreen (or the window-filling fallback) the game gets every pixel.
    return isPlayerFullscreen() ? null : 'player';
  }
  if (isScreenOpen('settings')) {
    const section = currentSettingsSection();
    if (section?.id === 'statistics') return 'statistics';
    return section?.report ? 'health' : 'settings';
  }
  if (isScreenOpen('game-menu')) return 'game-menu';
  if (isScreenOpen('save-picker')) return 'save-picker';
  if (screenHost.active?.choiceDialog) return 'choice';
  if (isScreenOpen('search-keyboard')) return 'search-keyboard';
  if (!state.gridColumns) return 'launcher';
  return state.gridMode === 'search' ? 'search-grid' : 'grid';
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
    .filter(([, , options]) => !options?.saves || hasSaves);
  const key = `${context}|${helpBar.device}|${hasSaves}`;
  if (key === helpBar.rendered) return;
  helpBar.rendered = key;

  const nodes = items.map(([keys, label, options = {}]) => {
    const action = HELP_BAR_ACTIONS[options.action];
    const item = document.createElement(action ? 'button' : 'span');
    item.className = action ? 'help-bar-item is-action' : 'help-bar-item';
    if (action) {
      item.type = 'button';
      item.tabIndex = -1;
      item.title = `Click: ${label}`;
      // A click must not move the keyboard focus (Space would click it again).
      item.addEventListener('mousedown', (event) => event.preventDefault?.());
      item.addEventListener('click', () => action());
    }
    // Each key is its own label ("HOLD SPACE" and "HOLD L2" are one); gamepad
    // face buttons are drawn as badges (the pixel font has no circled letters).
    for (const key of keys.split(/ (?!(?:SPACE|L2)$)/)) {
      const keyLabel = document.createElement('b');
      keyLabel.textContent = key;
      if (helpBar.device === 'gamepad' && /^[ABXY]$/.test(key)) keyLabel.className = 'help-bar-button';
      item.appendChild(keyLabel);
    }
    const text = document.createElement('span');
    text.textContent = label;
    item.appendChild(text);
    return item;
  });
  helpBar.element.replaceChildren(...nodes);
  helpBar.element.hidden = items.length === 0;
  document.body.classList.toggle('has-help-bar', helpBarEnabled());
}

window.LobbyHelpBar = Object.freeze({ noteInputDevice, refresh: renderHelpBar });
document.addEventListener('keydown', () => noteInputDevice('keyboard'), true);
if (helpBar.element) {
  setInterval(renderHelpBar, HELP_BAR_REFRESH_MS);
  renderHelpBar();
}
