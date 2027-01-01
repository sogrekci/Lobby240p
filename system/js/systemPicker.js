// The system picker (a screen over the whole window: see screenHost.js):
// every system and, below them, the collections and the genres, a tile each
// with its logo and number of games. The carousel (◀ ▶, L1/R1) stays the way to the next
// system; this is the way to any of them.
//
//   B, the gamepad's B (with no search to clear), a click on the system
//   logo, the help bar's ALL SYSTEMS   open it on the current system
//   arrows / D-pad                     choose a tile
//   Enter / A, a click                 open that system
//   B, Esc                             close
//
// The numbers need each system's game list: the picker opens at once and
// they fill in, one list after another, until it closes.

// The groups of tiles in order, each after its heading.
const PICKER_GROUPS = Object.freeze([
  { title: null, holds: (entry) => !isCollectionCard(entry) },
  { title: 'COLLECTIONS', holds: (entry) => isCollectionCard(entry) && !genreCardFor(entry.id) },
  { title: 'GENRES', holds: (entry) => isCollectionCard(entry) && !!genreCardFor(entry.id) },
]);

const systemPicker = { entries: [], tiles: [], index: 0, reading: 0 };

function openSystemPicker() {
  if (isScreenOpen('system-picker')) {
    closeScreen();
    return;
  }
  if (state.systems.length === 0 || state.initializing || isLauncherInputBlocked()) return;
  // The entries as the carousel would show them now, group after group.
  const entries = state.collectionCarousel ? buildCarousel() : state.systems;
  systemPicker.entries = PICKER_GROUPS.flatMap((group) => entries.filter(group.holds));
  const currentId = state.systems[state.currentIndex]?.id;
  openScreen({
    id: 'system-picker',
    commands: {
      up: () => selectSystemTile(tileInNextRow(systemTileBoxes(), systemPicker.index, -1)),
      down: () => selectSystemTile(tileInNextRow(systemTileBoxes(), systemPicker.index, 1)),
      left: () => selectSystemTile(systemPicker.index - 1),
      right: () => selectSystemTile(systemPicker.index + 1),
      primary: () => chooseSystemTile(),
      back: closeScreen,
    },
    keys: { b: closeScreen },
    onClose: () => {
      systemPicker.reading++;
      systemPicker.entries = [];
      systemPicker.tiles = [];
    },
  });
  renderSystemPicker();
  selectSystemTile(Math.max(0, systemPicker.entries.findIndex((entry) => entry.id === currentId)));
  readSystemCounts();
}

function renderSystemPicker() {
  const head = document.createElement('div');
  head.className = 'es-screen-head';
  const title = document.createElement('h2');
  title.className = 'es-screen-title';
  title.textContent = 'SYSTEMS';
  head.appendChild(title);

  const body = document.createElement('div');
  body.className = 'es-picker-body';
  body.setAttribute('role', 'listbox');
  body.setAttribute('aria-label', 'Systems');
  systemPicker.tiles = systemPicker.entries.map((entry, index) => createSystemTile(entry, index));
  for (const group of PICKER_GROUPS) {
    const tiles = systemPicker.tiles.filter((tile, index) => group.holds(systemPicker.entries[index]));
    if (tiles.length === 0) continue;
    if (group.title) {
      const heading = document.createElement('h3');
      heading.className = 'es-picker-title';
      heading.textContent = group.title;
      body.appendChild(heading);
    }
    const grid = document.createElement('div');
    grid.className = 'es-picker-grid';
    grid.replaceChildren(...tiles);
    body.appendChild(grid);
  }
  el.screen.replaceChildren(head, body);
}

function createSystemTile(entry, index) {
  const label = getSystemInfo(entry.id).label;
  const tile = document.createElement('div');
  tile.className = 'es-picker-tile';
  tile.setAttribute('role', 'option');
  tile.setAttribute('aria-selected', 'false');
  tile.setAttribute('aria-label', label);
  const name = document.createElement('div');
  name.className = 'es-picker-name';
  const count = document.createElement('div');
  count.className = 'es-picker-count';
  if (isGoneCard(entry)) {
    tile.classList.add('is-gone');
    count.textContent = goneCardText(entry).state;
  } else {
    // A list read before shows its number at once.
    count.textContent = isCollectionCard(entry) ? '' : gameCountText(state.cache[entry.id]);
  }
  // A background picture, as the system's own logo is (applyThemeAssets).
  const picture = new Image();
  picture.onload = () => {
    name.classList.add('is-logo');
    name.style.backgroundImage = `url("${picture.src}")`;
  };
  picture.onerror = () => { name.textContent = label; };
  picture.src = `${THEME_DATA_BASE}/logo/${entry.id}.svg`;
  tile.replaceChildren(name, count);
  tile.addEventListener('click', () => chooseSystemTile(index));
  return tile;
}

// '' while a list is not read, or could not be.
function gameCountText(entry) {
  if (!Array.isArray(entry?.games) || entry.error) return '';
  return `${entry.games.length} ${entry.games.length === 1 ? 'GAME' : 'GAMES'}`;
}

// One list after another, so a system opened meanwhile does not wait behind
// all of them on a slow drive. The collections come last: they are made of
// the systems' lists.
async function readSystemCounts() {
  const reading = ++systemPicker.reading;
  const { entries, tiles } = systemPicker;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (isGoneCard(entry)) continue;
    let text = '';
    try {
      text = gameCountText(await (isCollectionCard(entry) ? loadCollectionGames(entry.id) : loadSystemGames(entry.id)));
    } catch (error) {
      console.warn(`The games of ${entry.id} could not be counted:`, error);
    }
    if (reading !== systemPicker.reading) return;
    tiles[index].children[1].textContent = text;
  }
}

function systemTileBoxes() {
  return systemPicker.tiles.map((tile) => tile.getBoundingClientRect());
}

// The tile above (-1) or below (1): the nearest one of the next row, whose
// last tiles may be missing. Without such a row the index stays.
function tileInNextRow(boxes, index, direction) {
  const from = boxes[index];
  const distance = (box) => (box.top - from.top) * direction;
  const rows = boxes.map(distance).filter((value) => value > 1);
  if (rows.length === 0) return index;
  const next = Math.min(...rows);
  const middle = (box) => box.left + box.width / 2;
  let best = index;
  let off = Infinity;
  boxes.forEach((box, at) => {
    if (Math.abs(distance(box) - next) > 1) return;
    const away = Math.abs(middle(box) - middle(from));
    if (away < off) { best = at; off = away; }
  });
  return best;
}

function selectSystemTile(index) {
  const { tiles } = systemPicker;
  if (!tiles[index]) return;
  tiles[systemPicker.index]?.classList.remove('active');
  tiles[systemPicker.index]?.setAttribute('aria-selected', 'false');
  systemPicker.index = index;
  tiles[index].classList.add('active');
  tiles[index].setAttribute('aria-selected', 'true');
  tiles[index].scrollIntoView?.({ block: 'nearest' });
}

// Opens the chosen system; the current one just comes back.
function chooseSystemTile(index = systemPicker.index) {
  const id = systemPicker.entries[index]?.id;
  if (!id) return;
  const currentId = state.systems[state.currentIndex]?.id;
  closeScreen();
  if (id === currentId) return;
  if (state.collectionCarousel) state.systems = buildCarousel();
  const target = state.systems.findIndex((entry) => entry.id === id);
  renderSystem(target >= 0 ? target : 0);
  playUiSound('card');
  // As ◀ ▶ do: a drive plugged in or taken out since is noticed here.
  checkChosenFolders();
}

for (const logo of [el.systemLogo, el.systemLogoFallback]) {
  logo.title = 'All systems';
  logo.addEventListener('click', () => openSystemPicker());
}
