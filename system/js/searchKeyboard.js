// The on-screen keyboard (a screen over the game panel: see screenHost.js),
// so a gamepad alone can type. Two uses:
//
//   search  R2 opens it (the help bar's SEARCH does too after gamepad
//           input); the typed text goes into the search box and the
//           sidebar, which stays lit, filters as it changes. JUMP switches
//           the letters and digits to the A–Z jump (listView.js).
//   name    a name for a custom collection (gameMenu.js): the text stays in
//           the keyboard until DONE hands it over; CANCEL (or B) drops it.
//
//   D-pad / arrows  choose a key
//   A / Enter       type it (or run SPACE, DELETE, CLEAR, JUMP, DONE …);
//                   typing a name, Enter on a physical keyboard is DONE
//   X / Del, Bksp   delete the last character
//   Y               a space
//   B / Esc, R2     search: done (the text stays); name: cancel
//   Start           done
// The mouse clicks the keys; a physical keyboard types letters and digits.

const SEARCH_KEY_ROWS = Object.freeze([
  [...'ABCDEFGHIJKLM'],
  [...'NOPQRSTUVWXYZ'],
  [...'1234567890-\'.'],
  ['SPACE', 'DELETE', 'CLEAR', 'JUMP', 'DONE'],
].map(Object.freeze));
const NAME_KEY_ROWS = Object.freeze([
  ...SEARCH_KEY_ROWS.slice(0, 3),
  Object.freeze(['SPACE', 'DELETE', 'CLEAR', 'CANCEL', 'DONE']),
]);
const SEARCH_MAX_LENGTH = 60;

function keyboardRows(keyboard = state.searchKeyboard) {
  return keyboard?.mode === 'name' ? NAME_KEY_ROWS : SEARCH_KEY_ROWS;
}

function openSearchKeyboard() {
  if (isScreenOpen('search-keyboard')) {
    closeScreen();
    return;
  }
  if (state.systems.length === 0 || isLauncherInputBlocked()) return;
  openKeyboardScreen({ row: 0, column: 0, jump: false, mode: 'search' });
}

// A name: `onDone(text)` returns false to keep the keyboard open (e.g. the
// name exists already); `onClose(done)` runs once it has closed.
function openNameKeyboard({ title, text = '', maxLength = SEARCH_MAX_LENGTH, onDone, onClose }) {
  openKeyboardScreen({ row: 0, column: 0, jump: false, mode: 'name', title, text, maxLength, onDone, onClose });
}

function openKeyboardScreen(keyboard) {
  state.searchKeyboard = keyboard;
  const name = keyboard.mode === 'name';
  const typing = Object.fromEntries(SEARCH_KEY_ROWS.slice(0, 3).flat()
    .map((key) => [key.toLowerCase(), () => pressSearchKey(key)]));
  const cancel = () => finishKeyboard(false);
  openScreen({
    id: 'search-keyboard',
    area: 'game',
    liveSidebar: !name,
    typing: true,
    commands: {
      up: () => moveSearchKey(-1, 0),
      down: () => moveSearchKey(1, 0),
      left: () => moveSearchKey(0, -1),
      right: () => moveSearchKey(0, 1),
      // Typing a name on a physical keyboard ends with Enter; the gamepad's
      // A presses the chosen key.
      primary: () => (name && currentInputDevice() !== 'gamepad' ? finishKeyboard(true) : pressSearchKey()),
      delete: () => typeSearchText(null),
      favorite: () => typeSearchText(' '),
      back: name ? cancel : closeScreen,
      search: name ? cancel : closeScreen,
      start: () => finishKeyboard(true),
    },
    keys: { ...typing, ' ': () => typeSearchText(' ') },
    refresh: renderSearchKeyboard,
    onClose: () => {
      state.searchKeyboard = null;
    },
  });
  renderSearchKeyboard();
}

// DONE (true) or CANCEL (false). A name that is not taken keeps the
// keyboard open.
function finishKeyboard(done) {
  const keyboard = state.searchKeyboard;
  if (!keyboard) return;
  if (keyboard.mode !== 'name') {
    closeScreen();
    return;
  }
  if (done && keyboard.onDone?.(keyboard.text) === false) return;
  closeScreen();
  keyboard.onClose?.(done);
}

// Moves the selected key; between rows of different lengths the column
// keeps its relative position.
function moveSearchKey(rowDelta, columnDelta) {
  const keyboard = state.searchKeyboard;
  const keyRows = keyboardRows(keyboard);
  const rows = keyRows.length;
  if (rowDelta) {
    const from = keyRows[keyboard.row].length;
    keyboard.row = (keyboard.row + rowDelta + rows) % rows;
    const to = keyRows[keyboard.row].length;
    keyboard.column = Math.min(to - 1, Math.floor(((keyboard.column + 0.5) * to) / from));
  } else {
    const length = keyRows[keyboard.row].length;
    keyboard.column = (keyboard.column + columnDelta + length) % length;
  }
  renderSearchKeyboard();
}

function pressSearchKey(key = keyboardRows()[state.searchKeyboard.row][state.searchKeyboard.column]) {
  const keyboard = state.searchKeyboard;
  if (key === 'DONE') finishKeyboard(true);
  else if (key === 'CANCEL') finishKeyboard(false);
  else if (key === 'JUMP') {
    keyboard.jump = !keyboard.jump;
    renderSearchKeyboard();
  } else if (keyboard.jump && /^[A-Z0-9]$/.test(key)) {
    jumpToLetter(key);
    renderSearchKeyboard();
  } else if (key === 'DELETE') typeSearchText(null);
  else if (key === 'CLEAR') typeSearchText('', { replace: true });
  else if (key === 'SPACE') typeSearchText(' ');
  else typeSearchText(key);
}

// Adds text (null: deletes the last character). A search filters the list;
// a name stays in the keyboard, as typed (the keys are capitals).
function typeSearchText(text, { replace = false } = {}) {
  const keyboard = state.searchKeyboard;
  const name = keyboard?.mode === 'name';
  const current = name ? keyboard.text : el.searchInput.value;
  const limit = name ? keyboard.maxLength : SEARCH_MAX_LENGTH;
  let next;
  if (replace) next = text;
  else if (text === null) next = current.slice(0, -1);
  else next = (current + (name ? text : text.toLowerCase())).slice(0, limit);
  if (next === current) return;
  if (name) {
    keyboard.text = next;
  } else {
    el.searchInput.value = next;
    applySearch(next);
  }
  renderSearchKeyboard();
}

function renderSearchKeyboard() {
  const keyboard = state.searchKeyboard;
  if (!keyboard || !isScreenOpen('search-keyboard')) return;
  const name = keyboard.mode === 'name';
  const head = screenNode('div', 'es-screen-head');
  head.appendChild(screenNode('h2', 'es-screen-title', name ? keyboard.title : keyboard.jump ? 'JUMP TO' : 'SEARCH'));
  const field = screenNode('p', 'es-search-keyboard-text', `${(name ? keyboard.text : el.searchInput.value).toUpperCase()}_`);
  field.setAttribute('aria-live', 'polite');
  head.appendChild(field);
  head.appendChild(screenNode('span', 'es-screen-note', name
    ? `${keyboard.text.length} / ${keyboard.maxLength}`
    : `${state.filteredGames.length} ${state.filteredGames.length === 1 ? 'game' : 'games'}`));

  const grid = screenNode('div', 'es-search-keyboard');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', 'On-screen keyboard');
  const keyRows = keyboardRows(keyboard);
  keyRows.forEach((keys, rowIndex) => {
    const row = screenNode('div', `es-search-keyboard-row${rowIndex === keyRows.length - 1 ? ' is-actions' : ''}`);
    row.setAttribute('role', 'row');
    keys.forEach((key, columnIndex) => {
      const jumpOn = key === 'JUMP' && keyboard.jump;
      const button = screenNode('button', `es-search-key${jumpOn ? ' on' : ''}`, jumpOn ? 'JUMP ON' : key);
      button.type = 'button';
      button.tabIndex = -1;
      button.dataset.key = key;
      const active = rowIndex === keyboard.row && columnIndex === keyboard.column;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.addEventListener('click', () => {
        keyboard.row = rowIndex;
        keyboard.column = columnIndex;
        pressSearchKey(key);
      });
      row.appendChild(button);
    });
    grid.appendChild(row);
  });
  const body = screenNode('div', 'es-screen-report');
  body.appendChild(grid);
  const gamepad = currentInputDevice() === 'gamepad';
  const keys = screenNode('p', 'es-screen-keys es-save-picker-keys', name
    ? (gamepad ? 'A TYPE · X DELETE · Y SPACE · START DONE · B CANCEL' : 'TYPE LETTERS AND DIGITS · BACKSPACE DELETE · ESC CANCEL')
    : (gamepad ? 'A TYPE · X DELETE · Y SPACE · B / R2 DONE' : 'TYPE LETTERS AND DIGITS · BACKSPACE DELETE · ESC DONE'));
  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', name ? keyboard.title : 'Search');
  el.screen.replaceChildren(head, body, keys);
}
