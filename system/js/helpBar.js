// Help bar: a strip at the bottom of the window listing the controls of the
// current screen (start screen, launcher, screens, game, pause menu), with
// keyboard or gamepad names depending on the last input used.
// Items that do something are buttons for the mouse (direction hints are
// not), so every function stays reachable without a keyboard or gamepad.
// ui.helpBar=false hides it until the mouse moves: it then shows for a moment
// over the bottom of the page, as the only way a mouse reaches SETTINGS, the
// GAME MENU or BACK; a key or gamepad button takes it away.
// The context is derived from the DOM and state, so no screen has to report
// its changes: a cheap timer re-checks it and the DOM is only touched when the
// text changes.
// A strip that does not fit turns its pages (the first one longer); on the
// main screen the pages follow the selected game (saves, favourite, whether
// it can start).

const HELP_BAR_REFRESH_MS = 100;
// A new game on the same screen shows once the selection rests.
const HELP_BAR_SETTLE_MS = 300;
// How long page 1, page 2 (and any later page) stay; the fade between them.
const HELP_BAR_PAGE_MS = Object.freeze([8000, 4000]);
const HELP_BAR_FADE_MS = 250;
// With ui.helpBar=false: how long it stays after the mouse last moved, and
// where it does not come, having buttons for the mouse there already.
const HELP_BAR_PEEK_MS = 3000;
const HELP_BAR_NO_PEEK = new Set(['prompt', 'splash', 'player', 'pause', 'pause-saving', 'pause-closed', 'pause-shader', 'pause-cheats', 'pause-cheats-groups', 'pause-cheats-pages', 'pause-cheats-version', 'pause-cheats-search', 'pause-cheats-typing']);
// A thin line between the main screen's fixed items and the game's.
const HELP_BAR_DIVIDER = '|';

function cheatsHelpBar(act, jump = null) {
  const items = (confirm, back, page, search) => [
    ['↑↓', 'SELECT'], [confirm, act, { action: 'confirm' }],
    ...(jump ? [[page, jump, { action: 'jumpCheats' }], [search, 'SEARCH', { action: 'searchCheats' }]] : []),
    [back, 'BACK', { action: 'cancel' }],
  ];
  return { keyboard: items('ENTER', 'ESC', 'PGUP/PGDN', '/'), gamepad: items('A', 'B', 'L1/R1', 'R2') };
}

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
  // The attract mode (attractMode.js).
  attract: {
    keyboard: [['ENTER', 'GO TO THIS GAME', { action: 'primary' }], ['←→', 'ANOTHER GAME', { action: 'nextAttract' }], ['ANY KEY', 'BACK', { action: 'back' }]],
    gamepad: [['A', 'GO TO THIS GAME', { action: 'primary' }], ['←→', 'ANOTHER GAME', { action: 'nextAttract' }], ['B', 'BACK', { action: 'back' }]],
  },
  settings: {
    keyboard: [['↑↓', 'SELECT'], ['←→ ENTER', 'CHANGE', { action: 'primary' }], ['PGUP/PGDN', 'SECTION', { action: 'section' }],
      ['TAB', 'LEVEL', { action: 'level' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['↑↓', 'SELECT'], ['←→ A', 'CHANGE', { action: 'primary' }], ['L1/R1', 'SECTION', { action: 'section' }],
      ['SELECT', 'LEVEL', { action: 'level' }], ['B', 'BACK', { action: 'back' }]],
  },
  'lost-games': {
    keyboard: [['↑↓', 'SELECT'], ['ENTER', 'CHOOSE THE FILE', { action: 'primary' }], ['PGUP/PGDN', 'SECTION', { action: 'section' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['↑↓', 'SELECT'], ['A', 'CHOOSE THE FILE', { action: 'primary' }], ['L1/R1', 'SECTION', { action: 'section' }], ['B', 'BACK', { action: 'back' }]],
  },
  'lost-files': {
    keyboard: [['↑↓', 'SELECT'], ['ENTER', 'JOIN', { action: 'primary' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['↑↓', 'SELECT'], ['A', 'JOIN', { action: 'primary' }], ['B', 'BACK', { action: 'back' }]],
  },
  'system-picker': {
    keyboard: [['↑↓←→', 'CHOOSE'], ['ENTER', 'OPEN', { action: 'primary' }], ['B', 'CLOSE', { action: 'back' }], ['ESC', 'BACK', { action: 'back' }]],
    gamepad: [['D-PAD', 'CHOOSE'], ['A', 'OPEN', { action: 'primary' }], ['B', 'BACK', { action: 'back' }]],
  },
  'search-keyboard': {
    keyboard: [['A-Z 0-9', 'TYPE'], ['BACKSPACE', 'DELETE', { action: 'delete' }], ['ESC', 'DONE', { action: 'back' }]],
    gamepad: [['D-PAD', 'KEY'], ['A', 'TYPE', { action: 'primary' }], ['X', 'DELETE', { action: 'delete' }],
      ['Y', 'SPACE', { action: 'favorite' }], ['B R2', 'DONE', { action: 'back' }]],
  },
  player: {
    keyboard: [['ESC', 'HOLD: PAUSE MENU', { action: 'exit' }]],
    gamepad: [['SELECT+START', 'PAUSE MENU', { action: 'exit' }]],
  },
  pause: {
    keyboard: [['↑↓', 'CHOOSE'], ['ENTER', 'CONFIRM', { action: 'confirm' }], ['ESC', 'RESUME', { action: 'cancel' }]],
    gamepad: [['D-PAD', 'CHOOSE'], ['A', 'CONFIRM', { action: 'confirm' }], ['B', 'RESUME', { action: 'cancel' }]],
  },
  // SAVING…: no key does anything.
  'pause-saving': { keyboard: [], gamepad: [] },
  // An arcade game closed for its scores: only EXIT is left.
  'pause-closed': {
    keyboard: [['ENTER', 'CONFIRM', { action: 'confirm' }]],
    gamepad: [['A', 'CONFIRM', { action: 'confirm' }]],
  },
  'pause-shader': {
    keyboard: [['←→', 'SHADER', { action: 'nextShader' }], ['ENTER', 'KEEP', { action: 'confirm' }], ['ESC', 'UNDO', { action: 'cancel' }]],
    gamepad: [['←→', 'SHADER', { action: 'nextShader' }], ['A', 'KEEP', { action: 'confirm' }], ['B', 'UNDO', { action: 'cancel' }]],
  },
  'pause-controllers': {
    keyboard: [['←→', 'CHOOSE'], ['ENTER', 'CONFIRM', { action: 'confirm' }], ['ESC', 'BACK', { action: 'cancel' }]],
    gamepad: [['←→', 'CHOOSE'], ['A', 'CONFIRM', { action: 'confirm' }], ['B', 'BACK', { action: 'cancel' }]],
  },
  // CHEATS in the pause menu (playerCheats.js): a short list, one with a
  // search (its headings or pages), WHICH VERSION?, the search's results and
  // its on-screen keyboard.
  'pause-cheats': cheatsHelpBar('ON / OFF'),
  'pause-cheats-groups': cheatsHelpBar('ON / OFF', 'GROUP'),
  'pause-cheats-pages': cheatsHelpBar('ON / OFF', 'PAGE'),
  'pause-cheats-version': cheatsHelpBar('USE'),
  'pause-cheats-search': {
    keyboard: [['A-Z', 'TYPE'], ['↑↓', 'SELECT'], ['ENTER', 'ON / OFF', { action: 'confirm' }], ['ESC', 'END SEARCH', { action: 'cancel' }]],
    gamepad: [['↑↓', 'SELECT'], ['A', 'ON / OFF', { action: 'confirm' }], ['R2', 'TYPE', { action: 'searchCheats' }], ['B', 'END SEARCH', { action: 'cancel' }]],
  },
  'pause-cheats-typing': {
    keyboard: [['A-Z', 'TYPE'], ['↑↓', 'SELECT'], ['ENTER', 'ON / OFF', { action: 'confirm' }], ['ESC', 'END SEARCH', { action: 'cancel' }]],
    gamepad: [['D-PAD', 'CHOOSE'], ['A', 'TYPE', { action: 'confirm' }], ['X', 'DELETE'], ['Y', 'SPACE'], ['B R2', 'DONE', { action: 'cancel' }]],
  },
});

// The main screen (list and grid): the keys of each item per device (null:
// no key there) and the action of a click.
const HELP_BAR_LAUNCHER_ITEMS = Object.freeze({
  SYSTEM: { keyboard: 'PGUP/PGDN', gamepad: 'L1/R1', action: 'nextSystem' },
  'ALL SYSTEMS': { keyboard: 'B', gamepad: 'B', action: 'systems' },
  SEARCH: { keyboard: '/', gamepad: 'R2', action: 'search' },
  'GAME MENU': { keyboard: 'G', gamepad: 'SELECT', action: 'gameMenu' },
  PLAY: { keyboard: 'ENTER', gamepad: 'A', action: 'play' },
  'LOOK AGAIN': { keyboard: 'ENTER', gamepad: 'A', action: 'play' },
  CONTINUE: { keyboard: 'SPACE', gamepad: 'L2', action: 'continue' },
  SAVES: { keyboard: 'HOLD SPACE', gamepad: 'HOLD L2', action: 'saves' },
  FAVORITE: { keyboard: 'F', gamepad: 'Y', action: 'favorite' },
  UNFAVORITE: { keyboard: 'F', gamepad: 'Y', action: 'favorite' },
  SETTINGS: { keyboard: 'M', gamepad: 'START', action: 'settings' },
  'LIBRARY HEALTH': { keyboard: 'H', gamepad: null, action: 'health' },
  SURPRISE: { keyboard: 'R', gamepad: 'X', action: 'surprise' },
  LIST: { keyboard: 'O', gamepad: null, action: 'list' },
  STATISTICS: { keyboard: 'T', gamepad: null, action: 'statistics' },
});
// Page 1 starts with the same four items on every game; after the divider
// comes what suits the selected game. Page 2 holds the rest.
const HELP_BAR_CORE = Object.freeze(['SYSTEM', 'ALL SYSTEMS', 'SEARCH', 'GAME MENU']);
const HELP_BAR_GAME_STATES = Object.freeze({
  saves: { first: ['PLAY', 'CONTINUE', 'SAVES'], second: ['SETTINGS', 'FAVORITE'] },
  plain: { first: ['PLAY', 'FAVORITE', 'SETTINGS'], second: [] },
  favorite: { first: ['PLAY', 'SETTINGS'], second: ['FAVORITE'] },
  // No core, BIOS or EmulatorJS: SETTINGS and LIBRARY HEALTH say why.
  unplayable: { first: ['SETTINGS', 'LIBRARY HEALTH'], second: ['FAVORITE'] },
  none: { first: ['SETTINGS'], second: [] },
  // The card of a folder that is not there (libraryFoldersView.js).
  gone: { first: ['LOOK AGAIN', 'SETTINGS'], second: [] },
});
const HELP_BAR_LATER = Object.freeze(['SURPRISE', 'LIST', 'STATISTICS']);

// The selected game, as the main screen's pages see it.
function helpBarGameState() {
  if (isGoneCard(state.systems[state.currentIndex])) return 'gone';
  if (!state.activeGame?.romPath) return 'none';
  if (el.playBtn.disabled) return 'unplayable';
  if (state.saves.states.length > 0) return 'saves';
  return el.favoriteBtn.getAttribute('aria-pressed') === 'true' ? 'favorite' : 'plain';
}

// The main screen's pages: lists of [keys, label, options] items, with
// HELP_BAR_DIVIDER after the fixed ones.
function helpBarLauncherPages(context, device, gameState, favorite) {
  const rows = HELP_BAR_GAME_STATES[gameState] || HELP_BAR_GAME_STATES.none;
  const item = (label) => {
    const name = label === 'FAVORITE' && favorite ? 'UNFAVORITE' : label;
    const spec = HELP_BAR_LAUNCHER_ITEMS[name];
    if (isDevicePage() && name === 'LIBRARY HEALTH') return null;
    return spec[device] ? [spec[device], name, { action: spec.action }] : null;
  };
  const hints = gameState === 'gone' ? [] : context === 'grid'
    ? [[device === 'gamepad' ? 'D-PAD' : '↑↓←→', 'GAME']]
    : [['↑↓', 'GAME'], ['←→', 'PAGE']];
  return [
    // The card of a folder that is not there has no games to search.
    [...(gameState === 'gone' ? ['SYSTEM', 'ALL SYSTEMS'] : HELP_BAR_CORE).map(item), HELP_BAR_DIVIDER, ...rows.first.map(item)].filter(Boolean),
    [...[...rows.second, ...HELP_BAR_LATER].map(item).filter(Boolean), ...hints],
  ];
}

// A page wider than the room gives its last items to the next page, but
// BACK and CLOSE stay (keep). widths: each item's width with its gap;
// returns the indexes that move, in order.
function helpBarOverflow(widths, room, keep = () => false) {
  let used = widths.reduce((sum, width) => sum + width, 0);
  const moved = [];
  for (let index = widths.length - 1; index > 0 && used > room; index -= 1) {
    if (keep(index)) continue;
    used -= widths[index];
    moved.unshift(index);
  }
  return moved;
}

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
  health: () => toggleSettingsShortcut('library-health'),
  clearSearch: () => clearSearchShortcut(),
  nextSystem: () => stepSystem(1),
  systems: () => openSystemPicker(),
  back: () => screenCommand('back'),
  primary: () => screenCommand('primary'),
  section: () => screenCommand('nextSection'),
  level: () => screenCommand('level', 1),
  delete: () => screenCommand('delete'),
  exit: () => requestPlayerExit(),
  confirm: () => activatePlayerDialogSelection(),
  cancel: () => closePlayerDialog(),
  nextShader: () => stepShader(1),
  nextAttract: () => screenCommand('right'),
  jumpCheats: () => jumpCheats(1),
  searchCheats: () => searchCheats(),
});

// The start screen's strip also names the program: LOBBY240P at its left end,
// the version at its right end (none while the server has not said it).
const HELP_BAR_START = new Set(['prompt', 'splash']);

function helpBarNameNodes(context) {
  if (!HELP_BAR_START.has(context)) return [];
  return [['help-bar-name', 'LOBBY240P'], ['help-bar-version', state.about.info?.version || '']].map(([className, text]) => {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    return node;
  });
}

const helpBar = {
  element: document.getElementById('help-bar'),
  device: 'keyboard',
  rendered: '',
  // The screen (context and device) shown: a new one starts on page 1.
  screen: '',
  // A new text on the same screen waits until it has not changed for
  // HELP_BAR_SETTLE_MS.
  pending: '',
  pendingSince: 0,
  pages: [],
  page: 0,
  pageSince: 0,
  fadingSince: 0,
  pager: null,
  hovered: false,
  // ui.helpBar=false: shown until then, and where the mouse was.
  peekUntil: 0,
  mouse: null,
  // The window width: a new one splits the pages again.
  width: 0,
};

function noteInputDevice(device) {
  if (device !== 'keyboard' && device !== 'gamepad') return;
  helpBar.peekUntil = 0;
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
    if (playerSession.touch) return null;
    if (playerSession.dialogMode === 'shader') return 'pause-shader';
    if (playerSession.dialogMode === 'cheats') return cheatsHelpBarContext();
    if (playerSession.dialogMode === 'controllers') return 'pause-controllers';
    if (playerSession.dialogMode === 'saving') return 'pause-saving';
    if (playerSession.dialogOpen) return isPlayerGameClosed() ? 'pause-closed' : 'pause';
    // In fullscreen (or the window-filling fallback) the game gets every pixel.
    return isPlayerFullscreen() ? null : 'player';
  }
  if (isScreenOpen('attract')) return 'attract';
  if (isScreenOpen('settings')) {
    const section = currentSettingsSection();
    if (section?.id === 'statistics') return 'statistics';
    return section?.helpBar?.() || (section?.report ? 'health' : 'settings');
  }
  if (isScreenOpen('game-menu')) return 'game-menu';
  if (isScreenOpen('save-picker')) return 'save-picker';
  if (screenHost.active?.choiceDialog) return 'choice';
  if (isScreenOpen('search-keyboard')) return 'search-keyboard';
  if (isScreenOpen('system-picker')) return 'system-picker';
  if (!state.gridColumns) return 'launcher';
  return state.gridMode === 'search' ? 'search-grid' : 'grid';
}

function helpBarEnabled() {
  return !state.settings.loaded || effectiveSetting('ui.helpBar') !== false;
}

// Browsers also report a mouse that rests while the page moves under it
// (scrolling with the keyboard): only another place on the screen counts.
function noteMouseMove(event, now = Date.now()) {
  const last = helpBar.mouse;
  helpBar.mouse = { x: event.screenX, y: event.screenY };
  if (last && (last.x !== event.screenX || last.y !== event.screenY)) helpBar.peekUntil = now + HELP_BAR_PEEK_MS;
}

// The context to draw, or null for no bar.
function shownHelpBarContext(now) {
  const context = helpBarContext();
  if (helpBarEnabled()) return context;
  return now < helpBar.peekUntil && !HELP_BAR_NO_PEEK.has(context) ? context : null;
}

// PgUp/PgDn as this computer's keyboard has them: a MacBook's are Fn with
// the arrows.
function pagingKeysText() {
  return /^Mac/.test(navigator.platform || '') ? 'FN ↑↓' : 'PGUP/PGDN';
}

function helpBarItemNode(entry) {
  if (entry === HELP_BAR_DIVIDER) {
    const divider = document.createElement('span');
    divider.className = 'help-bar-divider';
    return divider;
  }
  const [keys, label, options = {}] = entry;
  const action = HELP_BAR_ACTIONS[options.action];
  const item = document.createElement(action ? 'button' : 'span');
  item.className = action ? 'help-bar-item is-action' : 'help-bar-item';
  if (action) {
    item.type = 'button';
    item.tabIndex = -1;
    item.title = `Click: ${label}`;
    item.dataset.action = options.action;
    // A click must not move the keyboard focus (Space would click it again).
    item.addEventListener('mousedown', (event) => event.preventDefault?.());
    item.addEventListener('click', () => action());
  }
  // Each key is its own label ("HOLD SPACE", "HOLD L2" and "FN ↑↓" are one); gamepad
  // face buttons are drawn as badges (the pixel font has no circled letters).
  const shown = keys === 'PGUP/PGDN' ? pagingKeysText() : keys;
  for (const key of shown.split(/ (?!(?:SPACE|L2|↑↓|KEY)$)/)) {
    const keyLabel = document.createElement('b');
    keyLabel.textContent = key;
    if (helpBar.device === 'gamepad' && /^[ABXY]$/.test(key)) keyLabel.className = 'help-bar-button';
    item.appendChild(keyLabel);
  }
  const text = document.createElement('span');
  text.textContent = label;
  item.appendChild(text);
  return item;
}

// Narrow windows: a page that does not fit moves its last items to the next
// page. Needs a laid-out strip (skipped where nothing is measured).
function fitHelpBarPages() {
  const bar = helpBar.element;
  const width = bar.clientWidth;
  if (!width) return;
  // The pager sits at the right; the centred page keeps clear of it on both
  // sides. It is measured with a number in it (showHelpBarPage writes the
  // real one); a single page that fits has no pager.
  helpBar.pager.textContent = '1/2';
  const roomBesidePager = width - 2 * (bar.getBoundingClientRect().right - helpBar.pager.getBoundingClientRect().left + 12);
  for (let index = 0; index < helpBar.pages.length; index += 1) {
    const page = helpBar.pages[index];
    const nodes = [...page.children];
    const widths = nodes.map((node, at) => node.getBoundingClientRect().width + (at ? 24 : 0));
    const alone = helpBar.pages.length === 1 && helpBarOverflow(widths, width - 80).length === 0;
    if (alone) continue;
    const moved = helpBarOverflow(widths, roomBesidePager, (at) => nodes[at].dataset?.action === 'back').map((at) => nodes[at]);
    if (moved.length === 0) continue;
    let next = helpBar.pages[index + 1];
    if (!next) {
      next = document.createElement('div');
      next.className = 'help-bar-page';
      bar.insertBefore(next, helpBar.pager);
      helpBar.pages.push(next);
    }
    const first = next.children[0] || null;
    for (const node of moved) {
      if (node.className === 'help-bar-divider') node.remove();
      else next.insertBefore(node, first);
    }
    // No divider at the end of a page.
    const last = page.children[page.children.length - 1];
    if (last?.className === 'help-bar-divider') last.remove();
  }
}

function showHelpBarPage(index, now = Date.now()) {
  helpBar.page = index;
  helpBar.pageSince = now;
  helpBar.fadingSince = 0;
  helpBar.pages.forEach((page, at) => {
    page.hidden = at !== index;
    page.classList.remove('fading');
  });
  helpBar.pager.textContent = helpBar.pages.length > 1 ? `${index + 1}/${helpBar.pages.length}` : '';
}

// Called on every refresh: fades the page out when its time is up, then shows
// the next one. The pointer on the strip holds the page.
function turnHelpBarPage(now = Date.now()) {
  if (helpBar.pages.length < 2) return;
  if (helpBar.hovered) { helpBar.pageSince = now; return; }
  if (helpBar.fadingSince) {
    if (now - helpBar.fadingSince >= HELP_BAR_FADE_MS) showHelpBarPage((helpBar.page + 1) % helpBar.pages.length, now);
    return;
  }
  const stay = HELP_BAR_PAGE_MS[helpBar.page] ?? HELP_BAR_PAGE_MS[HELP_BAR_PAGE_MS.length - 1];
  if (now - helpBar.pageSince < stay) return;
  helpBar.fadingSince = now;
  helpBar.pages[helpBar.page].classList.add('fading');
}

// settle: a change on the same screen waits for HELP_BAR_SETTLE_MS (the
// timer's calls); direct calls draw at once.
function renderHelpBar({ settle = false, now = Date.now() } = {}) {
  if (!helpBar.element) return;
  // The pointer on the strip keeps it.
  if (helpBar.hovered && now < helpBar.peekUntil) helpBar.peekUntil = now + HELP_BAR_PEEK_MS;
  const context = shownHelpBarContext(now);
  const device = helpBar.device;
  const main = context === 'launcher' || context === 'grid';
  const gameState = main ? helpBarGameState() : '';
  const favorite = main && el.favoriteBtn.getAttribute('aria-pressed') === 'true';
  // CONTINUE (search grid) shows only for a game that has saves.
  const hasSaves = state.saves.states.length > 0;
  const version = HELP_BAR_START.has(context) ? state.about.info?.version : '';
  const key = `${helpBarEnabled()}|${context}|${device}|${main ? `${gameState}|${favorite}` : hasSaves}|${helpBar.width || 0}|${version || ''}`;
  if (key === helpBar.rendered) { helpBar.pending = ''; return; }
  const screen = `${context}|${device}`;
  const sameScreen = screen === helpBar.screen;
  if (settle && sameScreen) {
    if (key !== helpBar.pending) {
      helpBar.pending = key;
      helpBar.pendingSince = now;
      return;
    }
    if (now - helpBar.pendingSince < HELP_BAR_SETTLE_MS) return;
  }
  helpBar.pending = '';
  helpBar.rendered = key;
  helpBar.screen = screen;

  let pages = [];
  if (main) pages = helpBarLauncherPages(context, device, gameState, favorite);
  else if (context) pages = [HELP_BAR_TEXT[context][device].filter(([, , options]) => (!options?.saves || hasSaves) && (options?.action !== 'delete' || isOwnersPage()))];
  pages = pages.filter((entries) => entries.length > 0);

  helpBar.pages = pages.map((entries) => {
    const page = document.createElement('div');
    page.className = 'help-bar-page';
    entries.forEach((entry) => page.appendChild(helpBarItemNode(entry)));
    return page;
  });
  // "1/2": a click turns the page (the pointer on the strip holds it).
  helpBar.pager = document.createElement('button');
  helpBar.pager.className = 'help-bar-pager';
  helpBar.pager.type = 'button';
  helpBar.pager.tabIndex = -1;
  helpBar.pager.title = 'More controls';
  helpBar.pager.addEventListener('mousedown', (event) => event.preventDefault?.());
  helpBar.pager.addEventListener('click', () => showHelpBarPage((helpBar.page + 1) % helpBar.pages.length));
  helpBar.element.replaceChildren(...helpBar.pages, helpBar.pager, ...helpBarNameNodes(context));
  helpBar.element.hidden = pages.length === 0;
  document.body.classList.toggle('has-help-bar', helpBarEnabled());
  document.body.classList.toggle('peeks-help-bar', !helpBarEnabled() && pages.length > 0);
  if (pages.length === 0) {
    helpBar.hovered = false; // a strip that goes reports no mouseleave
    return;
  }
  fitHelpBarPages();
  // A new game keeps the page shown; a new screen starts on page 1.
  showHelpBarPage(sameScreen ? Math.min(helpBar.page, helpBar.pages.length - 1) : 0, now);
}

window.LobbyHelpBar = Object.freeze({ noteInputDevice, refresh: renderHelpBar });
document.addEventListener('keydown', () => noteInputDevice('keyboard'), true);
document.addEventListener('mousemove', (event) => noteMouseMove(event), true);
if (helpBar.element) {
  helpBar.element.addEventListener('mouseenter', () => { helpBar.hovered = true; });
  helpBar.element.addEventListener('mouseleave', () => { helpBar.hovered = false; });
  // A new window width splits the pages again.
  window.addEventListener?.('resize', () => { helpBar.width = window.innerWidth; });
  setInterval(() => {
    renderHelpBar({ settle: true });
    turnHelpBarPage();
    refreshLanMark();
  }, HELP_BAR_REFRESH_MS);
  renderHelpBar();
  if (document.getElementById('splash-screen')) void loadAbout(); // the version; the next refresh draws it
}
