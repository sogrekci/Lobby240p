// CHEATS in the pause menu (1.2): the running game's cheats by name, from the
// user's CHEATS FOLDER (/api/cheats, cheatLibrary.js). The list takes the
// menu's place. Every cheat is off at every start: what is on is kept here,
// with the player, and nowhere else.
//
//   ↑↓              a row                 Enter / A / click   on or off
//   ←→              a choice (arcade)     Esc / B / ✕         a step back
//   PgUp PgDn, L1 R1  the next heading, or ten rows where there is none
//   / or R2         a search, in a list of more than 30: typed, or with an
//                   on-screen keyboard (gamepad, mouse)
//
// Console cheats are codes given to the core (adapter.setCheats). Arcade ones
// are options the core makes of a file it reads as it starts: the player page
// asks for that file here (LobbyPlayerHost.cheatFiles).

const CHEATS_TIMEOUT_MS = 5000;
const CHEATS_SEARCH_FROM = 31;
const CHEATS_PAGE = 10;
const CHEATS_SEARCH_LENGTH = 40;
const CHEATS_REPEAT_AFTER_MS = 400;
const CHEATS_REPEAT_MS = 90;
const CHEATS_VERSION_SETTING = 'cheats.version';
const CHEATS_KEY_ROWS = Object.freeze([...SEARCH_KEY_ROWS.slice(0, 3), Object.freeze(['SPACE', 'DELETE', 'CLEAR', 'DONE'])]);

// ---------- the game's cheats ----------

// Asks for the cheats as the player opens. The answer is in `data` (null
// before it, or when the server could not say).
function startPlayerCheats(systemId, romPath) {
  const cheats = {
    systemId,
    romPath,
    data: null,
    items: [], // { heading } or { name, choices, start, at, codes | option }
    mode: 'list', // or 'version'
    row: 0,
    search: null, // the text while searching
    keys: null, // the on-screen keyboard: { row, column }
    rows: [],
    nodes: [],
    countNode: null,
    helpNode: null,
    held: null, // a direction or L1/R1 held on the gamepad
    busy: false,
  };
  cheats.loading = readPlayerCheats(cheats, effectiveSetting(CHEATS_VERSION_SETTING, systemId, romPath)).then(() => {
    if (playerSession.cheats === cheats && playerSession.dialogMode === 'menu') {
      renderCheatsButton();
      updatePlayerDialogSelection();
    }
  });
  return cheats;
}

async function readPlayerCheats(cheats, version) {
  try {
    const query = `rom=${encodeURIComponent(cheats.romPath)}${version ? `&version=${encodeURIComponent(version)}` : ''}`;
    const response = await fetch(`/api/cheats?${query}`, { signal: window.AbortSignal?.timeout?.(CHEATS_TIMEOUT_MS) });
    const data = response.ok ? await response.json() : null;
    if (!Array.isArray(data?.items) || !Array.isArray(data.versions) || !Array.isArray(data.files)) return false;
    cheats.data = data;
    cheats.items = data.items.map((item) => {
      if (item.heading) return { heading: item.heading };
      if (item.codes) return { name: item.name, codes: item.codes, choices: ['OFF', 'ON'], start: 0, at: 0 };
      const start = Math.max(0, item.choices.findIndex((choice) => choice.value === item.start));
      const plain = item.choices.length === 2;
      const choices = item.choices.map(({ label }, index) => (index === start ? 'OFF' : plain ? 'ON' : label.toUpperCase()));
      return { name: item.name, values: item.choices.map(({ value }) => value), choices, start, at: start, option: null };
    });
    return true;
  } catch (error) {
    console.error('The cheats could not be read:', error);
    return false;
  }
}

async function playerCheatFiles() {
  const { cheats } = playerSession;
  await cheats?.loading;
  return cheats?.data?.files || [];
}

const isArcadeCheats = (cheats) => cheats.data.files.length > 0;
const isCheatOn = (item) => !item.heading && item.at !== item.start;
const cheatsOn = (cheats) => cheats.items.filter(isCheatOn).length;

// The core numbers its options in the file's order and writes _ for spaces.
// A cheat it did not take has none and is not shown. Read again each time the
// menu opens: EmulatorJS's own menu has these options too.
function bindArcadeCheats(cheats, adapter) {
  const options = adapter.arcadeCheats();
  const plain = (text) => text.replace(/[\s_]+/g, '_');
  let next = 0;
  for (const item of cheats.items) {
    if (item.heading) continue;
    const index = options.findIndex((option, i) => i >= next && plain(option.name) === plain(item.name));
    item.option = index < 0 ? null : options[index];
    if (index < 0) continue;
    next = index + 1;
    const at = item.values.indexOf(parseInt(item.option.value, 10));
    item.at = at < 0 ? item.start : at;
  }
}

const isCheatShown = (cheats, item) => !item.heading && (!isArcadeCheats(cheats) || !!item.option);

// Whether CHEATS has anything to show for the running game.
function cheatsAvailable() {
  const { cheats } = playerSession;
  const adapter = playerEmulatorAdapter();
  if (!cheats?.data || !adapter) return false;
  if (isArcadeCheats(cheats)) {
    if (!adapter.capabilities().arcadeCheats) return false;
    bindArcadeCheats(cheats, adapter);
    return cheats.items.some((item) => isCheatShown(cheats, item));
  }
  return adapter.capabilities().cheats === true && (cheats.items.length > 0 || cheats.data.versions.length > 0);
}

function renderCheatsButton(mode = playerSession.dialogMode) {
  const shown = mode === 'menu' && cheatsAvailable();
  el.playerDialogCheats.hidden = !shown;
  if (!shown) return;
  const on = cheatsOn(playerSession.cheats);
  el.playerDialogCheats.textContent = on ? `CHEATS: ${on} ON` : 'CHEATS';
}

// Gives the core what is on. Returns whether it could.
function applyCheats(cheats, changed = cheats.items) {
  const adapter = playerEmulatorAdapter();
  try {
    if (isArcadeCheats(cheats)) {
      for (const item of changed) {
        const value = item.option?.values.find((text) => parseInt(text, 10) === item.values[item.at]);
        if (value !== undefined) adapter.setArcadeCheat(item.option.key, value);
      }
    } else {
      adapter.setCheats(cheats.items.filter(isCheatOn).flatMap((item) => item.codes));
    }
    return true;
  } catch (error) {
    console.error('The cheats could not be changed:', error);
    return false;
  }
}

function setCheat(item, at) {
  const { cheats } = playerSession;
  const before = item.at;
  item.at = at;
  if (!applyCheats(cheats, [item])) item.at = before;
  drawCheatsValues();
}

// ---------- the list ----------

function openCheats() {
  if (playerSession.dialogMode !== 'menu' || !cheatsAvailable()) return;
  const { cheats } = playerSession;
  // Where the menu comes back to, also after a click.
  playerSession.dialogRow = pauseMenuRows().findIndex(([button]) => button === el.playerDialogCheats);
  playerSession.dialogMode = 'cheats';
  el.playerDialog.classList.add('choosing-cheats');
  Object.assign(cheats, { search: null, keys: null, held: null });
  showCheats(cheats.items.length ? 'list' : 'version');
}

function closeCheats() {
  playerSession.dialogMode = 'menu';
  el.playerDialog.classList.remove('choosing-cheats');
  el.playerCheats.replaceChildren();
  renderCheatsButton();
  updatePlayerDialogSelection();
}

// A step back: the keyboard, the search, WHICH VERSION? and the list.
function cheatsBack() {
  const { cheats } = playerSession;
  if (cheats.keys && currentInputDevice() === 'gamepad' && cheats.search) {
    cheats.keys = null; // the results stay, to walk them
    drawCheats();
  } else if (cheats.search !== null) {
    Object.assign(cheats, { search: null, keys: null });
    showCheats('list');
  } else if (cheats.mode === 'version' && cheats.items.length) showCheats('list');
  else closeCheats();
}

function showCheats(mode) {
  const { cheats } = playerSession;
  cheats.mode = mode;
  cheats.row = mode === 'list' ? 1 : 0; // the first cheat, not ALL OFF
  drawCheats();
}

const shownCheats = (cheats) => cheats.items.filter((item) => isCheatShown(cheats, item));
const hasCheatsSearch = (cheats) => cheats.mode === 'list' && shownCheats(cheats).length >= CHEATS_SEARCH_FROM;

// { heading }, { item } or { command, value, help, run }.
function cheatsRows(cheats) {
  const gameName = String(playerSession.name || '').toUpperCase();
  if (cheats.mode === 'version') {
    return [
      ...cheats.data.versions.map(({ name, count }) => ({
        command: name,
        value: name === cheats.data.version ? 'IN USE' : 'USE',
        plain: true,
        help: `${name}.cht · ${count} ${count === 1 ? 'cheat' : 'cheats'}. Your choice is remembered for this game.`,
        run: () => chooseCheatsVersion(name),
      })),
      { command: cheats.items.length ? 'BACK' : 'NONE OF THESE', value: cheats.items.length ? '' : 'BACK', help: `Nothing changes for ${gameName || 'this game'}.`, run: cheatsBack },
    ];
  }
  if (cheats.search) {
    const words = cheats.search.toLowerCase().split(/\s+/).filter(Boolean);
    return shownCheats(cheats).filter((item) => words.every((word) => item.name.toLowerCase().includes(word))).map((item) => ({ item }));
  }
  // A heading whose cheats the core did not take goes with them.
  const list = cheats.items.filter((item) => item.heading || isCheatShown(cheats, item))
    .filter((item, index, all) => !item.heading || (all[index + 1] && !all[index + 1].heading))
    .map((item) => (item.heading ? { heading: item.heading } : { item }));
  return [
    { command: 'ALL OFF', value: '', help: cheatsOn(cheats) ? 'Switch every cheat of this game off.' : 'No cheat is on.', run: switchCheatsOff },
    ...list,
    ...(cheats.data.versions.length > 1 ? [{
      command: 'OTHER VERSION…',
      value: '',
      help: `These are from ${cheats.data.version}.cht. Choose the file of another version when they do not work.`,
      run: () => showCheats('version'),
    }] : []),
  ];
}

function switchCheatsOff() {
  const { cheats } = playerSession;
  const changed = cheats.items.filter(isCheatOn);
  for (const item of changed) item.at = item.start;
  applyCheats(cheats, changed);
  drawCheats(); // its help changes too
}

// Another version's cheats are other codes: those that are on go off. The
// choice is kept as the game's setting, none when it is the file with the
// game's own name.
async function chooseCheatsVersion(name) {
  const { cheats, iframe } = playerSession;
  if (cheats.busy) return;
  if (name === cheats.data.version) {
    showCheats('list');
    return;
  }
  cheats.busy = true;
  const on = cheatsOn(cheats);
  const read = await readPlayerCheats(cheats, name);
  cheats.busy = false;
  if (playerSession.iframe !== iframe) return;
  if (!read) {
    drawCheats();
    setCheatsHelp('This file could not be read. Try again.');
    return;
  }
  if (on) applyCheats(cheats);
  const { systemId, romPath } = cheats;
  const gamePath = LobbySettingsSchema.gamePathFor(systemId, romPath);
  if (gamePath) saveSettingChange(settingsScope('game', { systemId, gamePath }), CHEATS_VERSION_SETTING, cheats.data.match === 'chosen' ? cheats.data.version : null);
  if (playerSession.dialogMode === 'cheats') showCheats('list');
}

// ---------- drawing ----------

// The whole panel. A move or a change only touches its rows
// (drawCheatsSelection, drawCheatsValues): the longest lists have thousands.
function drawCheats({ toTop = false } = {}) {
  const { cheats } = playerSession;
  cheats.rows = cheatsRows(cheats);
  const head = screenNode('div', 'es-player-cheats-head');
  head.appendChild(screenNode('h2', '', cheats.mode === 'version' ? 'WHICH VERSION?' : 'CHEATS'));
  cheats.countNode = screenNode('span', 'es-player-cheats-count');
  head.appendChild(cheats.countNode);
  const close = screenNode('button', 'es-player-cheats-close', '✕');
  close.type = 'button';
  close.tabIndex = -1;
  close.setAttribute('aria-label', 'Back');
  close.addEventListener('click', cheatsBack);
  head.appendChild(close);

  const gameName = String(playerSession.name || '').toUpperCase();
  const which = cheats.data.match
    ? `${gameName}. CODES DIFFER BETWEEN VERSIONS: CHOOSE YOURS.`
    : `NO FILE IS NAMED EXACTLY AS ${gameName || 'THIS GAME'}. CODES DIFFER BETWEEN VERSIONS: CHOOSE YOURS.`;
  const parts = [head, screenNode('p', 'es-player-cheats-game', cheats.mode === 'version' ? which : gameName)];
  if (hasCheatsSearch(cheats)) {
    const typing = cheats.search !== null;
    const field = screenNode('button', `es-player-cheats-search${typing ? ' typing' : ''}`,
      typing ? `${cheats.search.toUpperCase()}_` : `${currentInputDevice() === 'gamepad' ? 'R2' : '/'} SEARCH`);
    field.type = 'button';
    field.tabIndex = -1;
    field.addEventListener('click', () => searchCheats({ keys: true }));
    parts.push(field);
    if (cheats.keys) parts.push(cheatsKeyboardNode(cheats));
  }
  const list = screenNode('ul', 'es-player-cheats-list');
  list.setAttribute('role', 'listbox');
  cheats.nodes = cheats.rows.map((entry, index) => {
    if (entry.heading) return screenNode('li', 'es-player-cheat-heading', entry.heading);
    const node = screenNode('li', `es-player-cheat${entry.command && !entry.plain ? ' is-command' : ''}`);
    node.setAttribute('role', 'option');
    node.appendChild(screenNode('span', 'es-player-cheat-name', entry.command || entry.item.name));
    node.appendChild(screenNode('span', 'es-player-cheat-value', entry.command ? entry.value : ''));
    node.addEventListener('click', () => {
      cheats.row = index;
      drawCheatsSelection();
      activateCheatsRow({ click: true });
    });
    return node;
  });
  for (const node of cheats.nodes) list.appendChild(node);
  if (!cheats.nodes.length) list.appendChild(screenNode('li', 'es-player-cheat-heading', 'NO CHEAT HAS THIS NAME'));
  cheats.helpNode = screenNode('p', 'es-player-cheats-help');
  parts.push(list, cheats.helpNode);
  el.playerCheats.replaceChildren(...parts);
  cheats.row = Math.max(0, Math.min(cheats.row, cheats.rows.length - 1));
  if (cheats.rows[cheats.row]?.heading) cheats.row += 1;
  drawCheatsValues();
  drawCheatsSelection({ toTop });
}

function setCheatsHelp(text) {
  const node = playerSession.cheats.helpNode;
  if (node) node.textContent = text;
}

function drawCheatsValues() {
  const { cheats } = playerSession;
  cheats.rows.forEach(({ item }, index) => {
    if (!item) return;
    const node = cheats.nodes[index].children[1];
    const text = item.choices[item.at];
    node.textContent = item.choices.length > 2 ? `◀ ${text} ▶` : text;
    node.classList.toggle('on', isCheatOn(item));
  });
  drawCheatsCount();
}

function drawCheatsCount() {
  const { cheats } = playerSession;
  const node = cheats.countNode;
  if (!node) return;
  const on = cheatsOn(cheats);
  const total = cheats.search ? cheats.rows.length : shownCheats(cheats).length;
  const at = cheats.rows[cheats.row]?.item ? cheats.rows.slice(0, cheats.row + 1).filter((entry) => entry.item).length : 0;
  node.textContent = cheats.mode === 'version' ? '' : `${on ? `${on} ON · ` : ''}${hasCheatsSearch(cheats) && at ? `${at} / ` : ''}${total}`;
  node.classList.toggle('on', on > 0);
}

// toTop: a jump shows its group from the heading on.
function drawCheatsSelection({ toTop = false } = {}) {
  const { cheats } = playerSession;
  cheats.nodes.forEach((node, index) => {
    if (cheats.rows[index].heading) return;
    node.classList.toggle('selected', index === cheats.row);
    node.setAttribute('aria-selected', index === cheats.row ? 'true' : 'false');
  });
  const entry = cheats.rows[cheats.row];
  const works = isArcadeCheats(cheats)
    ? 'Works at once. From then on saves are marked CHEATS, and the scores of this play are not kept.'
    : 'Works at once. Saves made from then on are marked CHEATS.';
  setCheatsHelp(entry ? entry.help || works : '');
  drawCheatsCount();
  const first = cheats.row <= 1 || cheats.rows.slice(0, cheats.row).every((row) => row.heading || row.command);
  const withHeading = cheats.rows[cheats.row - 1]?.heading ? cheats.nodes[cheats.row - 1] : null;
  if (first) cheats.nodes[0]?.scrollIntoView?.({ block: 'nearest' });
  else if (toTop) (withHeading || cheats.nodes[cheats.row])?.scrollIntoView?.({ block: 'start' });
  else withHeading?.scrollIntoView?.({ block: 'nearest' });
  cheats.nodes[cheats.row]?.scrollIntoView?.({ block: 'nearest' });
}

// ---------- moving and changing ----------

function moveCheats(delta) {
  const { cheats } = playerSession;
  let next = cheats.row + delta;
  while (cheats.rows[next]?.heading) next += delta;
  if (!cheats.rows[next]) return;
  cheats.row = next;
  drawCheatsSelection();
}

function jumpCheats(delta) {
  const { cheats } = playerSession;
  const starts = cheats.rows.flatMap((entry, index) => (entry.heading ? [index + 1] : []));
  const last = cheats.rows.length - 1;
  if (last < 0) return;
  if (starts.length) cheats.row = delta > 0 ? starts.find((start) => start > cheats.row) ?? last : starts.filter((start) => start < cheats.row).pop() ?? 0;
  else cheats.row = Math.max(0, Math.min(last, cheats.row + delta * CHEATS_PAGE));
  drawCheatsSelection({ toTop: starts.length > 0 });
}

// ←→: only a cheat's choice, never a command.
function stepCheat(delta) {
  const item = playerSession.cheats.rows[playerSession.cheats.row]?.item;
  if (item) setCheat(item, (item.at + delta + item.choices.length) % item.choices.length);
}

// Enter / A / a click; with the on-screen keyboard A types.
function activateCheatsRow({ click = false } = {}) {
  const { cheats } = playerSession;
  if (!click && cheats.keys && currentInputDevice() === 'gamepad') {
    pressCheatsKey();
    return;
  }
  const entry = cheats.rows[cheats.row];
  if (entry?.item) stepCheat(1);
  else entry?.run?.();
}

// ---------- the search ----------

// keys: with the on-screen keyboard (a click, or a gamepad's R2).
function searchCheats({ keys = currentInputDevice() === 'gamepad' } = {}) {
  const { cheats } = playerSession;
  if (!hasCheatsSearch(cheats)) return;
  cheats.search ??= '';
  cheats.keys = keys ? cheats.keys || { row: 0, column: 0 } : null;
  cheats.row = cheats.search ? 0 : 1;
  drawCheats();
}

function typeCheatsSearch(text) {
  const { cheats } = playerSession;
  const next = text === null ? cheats.search.slice(0, -1) : (cheats.search + text.toLowerCase()).slice(0, CHEATS_SEARCH_LENGTH);
  setCheatsSearch(next);
}

function setCheatsSearch(text) {
  const { cheats } = playerSession;
  cheats.search = text;
  cheats.row = text ? 0 : 1;
  drawCheats();
}

function pressCheatsKey(key = CHEATS_KEY_ROWS[playerSession.cheats.keys.row][playerSession.cheats.keys.column]) {
  const { cheats } = playerSession;
  if (key === 'DONE') {
    if (cheats.search) {
      cheats.keys = null;
      drawCheats();
    } else cheatsBack();
  } else if (key === 'DELETE') typeCheatsSearch(null);
  else if (key === 'CLEAR') setCheatsSearch('');
  else typeCheatsSearch(key === 'SPACE' ? ' ' : key);
}

// Between rows of different lengths the column keeps its relative position.
function moveCheatsKey(rows, columns) {
  const { keys } = playerSession.cheats;
  const from = CHEATS_KEY_ROWS[keys.row].length;
  keys.row = (keys.row + rows + CHEATS_KEY_ROWS.length) % CHEATS_KEY_ROWS.length;
  const to = CHEATS_KEY_ROWS[keys.row].length;
  keys.column = rows ? Math.min(to - 1, Math.floor(((keys.column + 0.5) * to) / from)) : (keys.column + columns + to) % to;
  drawCheats();
}

function cheatsKeyboardNode(cheats) {
  const grid = screenNode('div', 'es-search-keyboard es-player-cheats-keys');
  CHEATS_KEY_ROWS.forEach((keys, rowIndex) => {
    const row = screenNode('div', `es-search-keyboard-row${rowIndex === CHEATS_KEY_ROWS.length - 1 ? ' is-actions' : ''}`);
    keys.forEach((key, columnIndex) => {
      const active = currentInputDevice() === 'gamepad' && rowIndex === cheats.keys.row && columnIndex === cheats.keys.column;
      const button = screenNode('button', `es-search-key${active ? ' active' : ''}`, key);
      button.type = 'button';
      button.tabIndex = -1;
      button.addEventListener('click', () => {
        cheats.keys = { row: rowIndex, column: columnIndex };
        pressCheatsKey(key);
      });
      row.appendChild(button);
    });
    grid.appendChild(row);
  });
  return grid;
}

// ---------- keys and the gamepad ----------

// Every key is the list's while it is open. Only keys that move or type
// repeat: the Enter that opened it must not switch a cheat on.
function handleCheatsKey(event) {
  const { cheats } = playerSession;
  const { key } = event;
  const moves = { ArrowUp: () => moveCheats(-1), ArrowDown: () => moveCheats(1), PageUp: () => jumpCheats(-1), PageDown: () => jumpCheats(1) };
  const typing = cheats.search !== null;
  const browserKey = event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(key);
  event.stopImmediatePropagation?.();
  if (browserKey) return;
  event.preventDefault?.();
  if (Object.hasOwn(moves, key)) moves[key]();
  else if (typing && key === 'Backspace') typeCheatsSearch(null);
  else if (typing && key.length === 1) typeCheatsSearch(key);
  else if (event.repeat) return;
  else if (key === 'ArrowLeft' || key === 'ArrowRight') stepCheat(key === 'ArrowLeft' ? -1 : 1);
  else if (key === 'Tab') moveCheats(event.shiftKey ? -1 : 1);
  else if (key === 'Enter' || key === ' ') activateCheatsRow();
  else if (key === 'Escape') cheatsBack();
  else if (key === '/') searchCheats({ keys: false });
}

// A direction or L1/R1 held down goes on by itself.
function pollCheatsPad(now, pressed, previous, directions) {
  const { cheats } = playerSession;
  const edge = (index) => pressed[index] && !previous[index];
  const typing = !!cheats.keys;
  const step = (rows, columns) => (typing ? moveCheatsKey(rows, columns) : rows ? moveCheats(rows) : stepCheat(columns));
  const held = [
    ['up', directions.up, () => step(-1, 0)],
    ['down', directions.down, () => step(1, 0)],
    ['left', directions.left, () => step(0, -1)],
    ['right', directions.right, () => step(0, 1)],
    ['l1', pressed[4], () => jumpCheats(-1)],
    ['r1', pressed[5], () => jumpCheats(1)],
  ].find(([, on]) => on);
  if (!held) cheats.held = null;
  else if (cheats.held?.name !== held[0]) {
    cheats.held = { name: held[0], next: now + CHEATS_REPEAT_AFTER_MS };
    held[2]();
  } else if (now >= cheats.held.next && (typing || !['left', 'right'].includes(held[0]))) {
    cheats.held.next = now + CHEATS_REPEAT_MS;
    held[2]();
  }
  if (edge(0)) activateCheatsRow();
  else if (edge(1)) cheatsBack();
  else if (edge(7) || (typing && edge(GAMEPAD_START))) {
    if (typing) pressCheatsKey('DONE');
    else searchCheats();
  } else if (typing && edge(2)) typeCheatsSearch(null);
  else if (typing && edge(3)) typeCheatsSearch(' ');
}

function cheatsHelpBarContext() {
  const { cheats } = playerSession;
  if (cheats.mode === 'version') return 'pause-cheats-version';
  if (cheats.keys) return 'pause-cheats-typing';
  if (cheats.search !== null) return 'pause-cheats-search';
  if (!hasCheatsSearch(cheats)) return 'pause-cheats';
  return cheats.rows.some((entry) => entry.heading) ? 'pause-cheats-groups' : 'pause-cheats-pages';
}

el.playerDialogCheats.addEventListener('click', openCheats);
