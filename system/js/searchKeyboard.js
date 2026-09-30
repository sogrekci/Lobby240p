// The on-screen keyboard for search (a screen over the game panel: see
// screenHost.js), so a gamepad alone can search. R2 opens it (the help bar's
// SEARCH does too after gamepad input); the typed text goes into the search
// box and the sidebar, which stays lit, filters as it changes.
//
//   D-pad / arrows  choose a key
//   A / Enter       type it (or run SPACE, DELETE, CLEAR, DONE)
//   X / Del, Bksp   delete the last character
//   Y               a space
//   B / Esc, R2     done (the text stays)
// JUMP switches the letters and digits from typing to the A–Z jump
// (listView.js): the list moves to the next game starting with the key.
// The mouse clicks the keys; a physical keyboard types letters and digits.

const SEARCH_KEY_ROWS = Object.freeze([
  [...'ABCDEFGHIJKLM'],
  [...'NOPQRSTUVWXYZ'],
  [...'1234567890-\'.'],
  ['SPACE', 'DELETE', 'CLEAR', 'JUMP', 'DONE'],
].map(Object.freeze));
const SEARCH_MAX_LENGTH = 60;

function openSearchKeyboard() {
  if (isScreenOpen('search-keyboard')) {
    closeScreen();
    return;
  }
  if (state.systems.length === 0 || isLauncherInputBlocked()) return;
  const keyboard = { row: 0, column: 0, jump: false };
  state.searchKeyboard = keyboard;
  const typing = Object.fromEntries(SEARCH_KEY_ROWS.slice(0, 3).flat()
    .map((key) => [key.toLowerCase(), () => pressSearchKey(key)]));
  openScreen({
    id: 'search-keyboard',
    area: 'game',
    liveSidebar: true,
    commands: {
      up: () => moveSearchKey(-1, 0),
      down: () => moveSearchKey(1, 0),
      left: () => moveSearchKey(0, -1),
      right: () => moveSearchKey(0, 1),
      primary: pressSearchKey,
      delete: () => typeSearchText(null),
      favorite: () => typeSearchText(' '),
      back: closeScreen,
      search: closeScreen,
      start: closeScreen,
    },
    keys: { ...typing, ' ': () => typeSearchText(' ') },
    refresh: renderSearchKeyboard,
    onClose: () => {
      state.searchKeyboard = null;
    },
  });
  renderSearchKeyboard();
}

// Moves the selected key; between rows of different lengths the column
// keeps its relative position.
function moveSearchKey(rowDelta, columnDelta) {
  const keyboard = state.searchKeyboard;
  const rows = SEARCH_KEY_ROWS.length;
  if (rowDelta) {
    const from = SEARCH_KEY_ROWS[keyboard.row].length;
    keyboard.row = (keyboard.row + rowDelta + rows) % rows;
    const to = SEARCH_KEY_ROWS[keyboard.row].length;
    keyboard.column = Math.min(to - 1, Math.floor(((keyboard.column + 0.5) * to) / from));
  } else {
    const length = SEARCH_KEY_ROWS[keyboard.row].length;
    keyboard.column = (keyboard.column + columnDelta + length) % length;
  }
  renderSearchKeyboard();
}

function pressSearchKey(key = SEARCH_KEY_ROWS[state.searchKeyboard.row][state.searchKeyboard.column]) {
  if (key === 'DONE') closeScreen();
  else if (key === 'JUMP') {
    state.searchKeyboard.jump = !state.searchKeyboard.jump;
    renderSearchKeyboard();
  } else if (state.searchKeyboard.jump && /^[A-Z0-9]$/.test(key)) {
    jumpToLetter(key);
    renderSearchKeyboard();
  } else if (key === 'DELETE') typeSearchText(null);
  else if (key === 'CLEAR') typeSearchText('', { replace: true });
  else if (key === 'SPACE') typeSearchText(' ');
  else typeSearchText(key);
}

// Adds text (null: deletes the last character) and filters the list.
function typeSearchText(text, { replace = false } = {}) {
  const current = el.searchInput.value;
  let next;
  if (replace) next = text;
  else if (text === null) next = current.slice(0, -1);
  else next = (current + text.toLowerCase()).slice(0, SEARCH_MAX_LENGTH);
  if (next === current) return;
  el.searchInput.value = next;
  applySearch(next);
  renderSearchKeyboard();
}

function renderSearchKeyboard() {
  const keyboard = state.searchKeyboard;
  if (!keyboard || !isScreenOpen('search-keyboard')) return;
  const head = screenNode('div', 'es-screen-head');
  head.appendChild(screenNode('h2', 'es-screen-title', keyboard.jump ? 'JUMP TO' : 'SEARCH'));
  const field = screenNode('p', 'es-search-keyboard-text', `${el.searchInput.value.toUpperCase()}_`);
  field.setAttribute('aria-live', 'polite');
  head.appendChild(field);
  head.appendChild(screenNode('span', 'es-screen-note', `${state.filteredGames.length} ${state.filteredGames.length === 1 ? 'game' : 'games'}`));

  const grid = screenNode('div', 'es-search-keyboard');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', 'On-screen keyboard');
  SEARCH_KEY_ROWS.forEach((keys, rowIndex) => {
    const row = screenNode('div', `es-search-keyboard-row${rowIndex === SEARCH_KEY_ROWS.length - 1 ? ' is-actions' : ''}`);
    row.setAttribute('role', 'row');
    keys.forEach((key, columnIndex) => {
      const button = screenNode('button', `es-search-key${key === 'JUMP' && keyboard.jump ? ' on' : ''}`,
        key === 'JUMP' && keyboard.jump ? 'JUMP ON' : key);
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
  const keys = screenNode('p', 'es-screen-keys es-save-picker-keys', currentInputDevice() === 'gamepad'
    ? 'A TYPE · X DELETE · Y SPACE · B / R2 DONE'
    : 'TYPE LETTERS AND DIGITS · BACKSPACE DELETE · ESC DONE');
  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', 'Search');
  el.screen.replaceChildren(head, body, keys);
}
