// The game list as the user arranges it (Phase 7.2): the sort (list.sort,
// one global setting), the card's filters (kept per card for the session),
// 1G1R grouping of versions (library.group), A–Z jumps and SEARCH ALL GAMES. applySearch (systemView.js) lists
// listedGames() and searches within them; the GAME MENU's LIST section
// (gameMenu.js) changes them.

const LIST_FILTERS = Object.freeze([
  { id: 'genre', label: 'GENRE', value: gameGenre, help: 'Only games of this genre. The names are the same on every system.' },
  { id: 'players', label: 'PLAYERS', value: gamePlayersText, help: 'Only games for this number of players.' },
  { id: 'developer', label: 'DEVELOPER', field: 'developer', help: 'Only games by this developer.' },
  { id: 'publisher', label: 'PUBLISHER', field: 'publisher', help: 'Only games by this publisher.' },
  { id: 'yearFrom', label: 'YEAR FROM', year: 'from', help: 'Only games released in this year or later. Games without a year are left out.' },
  { id: 'yearTo', label: 'YEAR TO', year: 'to', help: 'Only games released in this year or earlier. Games without a year are left out.' },
  { id: 'favorites', label: 'FAVORITES ONLY', boolean: true, help: 'Only your Favorite games.' },
].map(Object.freeze));

function currentCardId() {
  return state.systems[state.currentIndex]?.id || null;
}

function listFilters() {
  return state.listFilters[currentCardId()] || {};
}

function activeFilterCount(filters = listFilters()) {
  return Object.keys(filters).length;
}

function gameYear(game) {
  const match = String(game?.releaseDate || '').match(/^(\d{4})/);
  return match ? Number(match[1]) : null;
}

function filterFieldValue(game, filter) {
  const value = filter.value ? filter.value(game) : game?.[filter.field];
  return typeof value === 'string' ? value.trim() : '';
}

// The values a filter offers: null (ALL) and what the card's games have.
function filterChoices(filter) {
  if (filter.boolean) return [false, true];
  const values = new Set();
  for (const game of state.activeGames) {
    const value = filter.year ? gameYear(game) : filterFieldValue(game, filter);
    if (value) values.add(value);
  }
  const sorted = [...values].sort((a, b) => (filter.year
    ? a - b
    : String(a).localeCompare(String(b), 'en', { sensitivity: 'base' })));
  return [null, ...sorted];
}

function filterValueText(filter, value) {
  if (filter.boolean) return value ? 'ON' : 'OFF';
  return value === null || value === undefined ? 'ALL' : String(value).toUpperCase();
}

// favorites: the Favorites' keys (favoriteKeys), read once for a whole list.
function gameMatchesFilters(game, filters, favorites) {
  for (const [id, value] of Object.entries(filters)) {
    const filter = LIST_FILTERS.find((candidate) => candidate.id === id);
    if (!filter) continue;
    if (filter.boolean) {
      if (!favorites.has(LobbyLibraryState.createGameKey(game.systemId, game.romPath))) return false;
    } else if (filter.year) {
      const year = gameYear(game);
      if (year === null || (filter.year === 'from' ? year < value : year > value)) return false;
    } else if (filterFieldValue(game, filter) !== value) {
      return false;
    }
  }
  return true;
}

// ---------- sorting ----------

function sortByName(a, b) {
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
}

// Higher first; games without a value (null) go last, then by name.
function sortDescending(value) {
  return (a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null && vb === null) return sortByName(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va || sortByName(a, b);
  };
}

function historyRecordsByGame() {
  const records = new Map();
  for (const record of libraryRecords()) records.set(`${record.systemId}\0${record.romPath}`, record);
  return records;
}

function sortedGames(games, sort = effectiveSetting('list.sort') || 'default') {
  if (sort === 'default') return games.slice();
  if (sort === 'name') return games.slice().sort(sortByName);
  if (sort === 'year') {
    // Oldest first, games without a year last.
    return games.slice().sort((a, b) => {
      const ya = gameYear(a);
      const yb = gameYear(b);
      if (ya === null || yb === null) return (ya === null) - (yb === null) || sortByName(a, b);
      return ya - yb || sortByName(a, b);
    });
  }
  if (sort === 'rating') {
    return games.slice().sort(sortDescending((game) => {
      const rating = Number(game.rating);
      return game.rating !== undefined && game.rating !== null && game.rating !== '' && Number.isFinite(rating) ? rating : null;
    }));
  }
  const records = historyRecordsByGame();
  const field = { lastplayed: 'lastPlayed', playcount: 'playCount', playtime: 'playTime' }[sort];
  if (!field) return games.slice();
  return games.slice().sort(sortDescending((game) => {
    const value = records.get(`${game.systemId}\0${game.romPath}`)?.[field];
    return Number.isFinite(value) && value > 0 ? value : null;
  }));
}

// ---------- 1G1R: one row per game, its versions behind it ----------

const versionInfoCache = new WeakMap();

// A game's group (its system and its title without tags) and what tells its
// versions apart. Tags come from the name and the file name: a scraped
// gamelist often has a clean name and keeps the tags in the file name. The
// group's title comes from a tagged (No-Intro style) file name first, since
// a scraped name may differ between versions ("ActRaiser 2 : Chinmoku e no
// Seisen"); an untagged file name (an arcade set such as sf2ce) leaves it to
// the gamelist name.
function versionInfo(game) {
  let info = versionInfoCache.get(game);
  if (info) return info;
  const fromName = LobbyRomNames.parseRomName(game.name);
  const fileName = String(game.romPath || '').split('/').pop().replace(/\.[^.]+$/, '');
  const fromFile = LobbyRomNames.parseRomName(fileName);
  const primary = fromFile.tagged && fromFile.key ? fromFile : (fromName.key ? fromName : fromFile);
  info = {
    key: `${game.systemId}\0${primary.key}`,
    regions: [...new Set([...fromName.regions, ...fromFile.regions])],
    revision: Math.max(fromName.revision, fromFile.revision),
    verified: fromName.verified || fromFile.verified,
    extras: primary.extras,
    fileName,
  };
  versionInfoCache.set(game, info);
  return info;
}

// The version a group's row shows: the one chosen in VERSIONS this session,
// else the last played, else the best region (library.region), then the one
// with the fewest extra tags (the plain release before an (Arcade) or
// (Beta)), then the highest revision, then a verified dump [!], then the
// list's order.
function pickVersion(versions, records) {
  const chosen = state.groupChoice[versionInfo(versions[0]).key];
  const choice = chosen && versions.find((game) => game.romPath === chosen);
  if (choice) return choice;
  let played = null;
  let playedAt = 0;
  for (const game of versions) {
    const lastPlayed = records.get(`${game.systemId}\0${game.romPath}`)?.lastPlayed;
    if (Number.isFinite(lastPlayed) && lastPlayed > playedAt) {
      played = game;
      playedAt = lastPlayed;
    }
  }
  if (played) return played;
  const preferred = effectiveSetting('library.region') || 'usa';
  return versions.slice().sort((a, b) => {
    const va = versionInfo(a);
    const vb = versionInfo(b);
    return LobbyRomNames.regionRank(va.regions, preferred) - LobbyRomNames.regionRank(vb.regions, preferred) ||
      va.extras - vb.extras || vb.revision - va.revision || (vb.verified - va.verified);
  })[0];
}

// One row per group, where its first version stood; state.gameVersions maps
// each shown game to its versions.
function groupedGames(games) {
  const groups = new Map();
  for (const game of games) {
    const { key } = versionInfo(game);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(game);
  }
  const records = historyRecordsByGame();
  const shown = [];
  for (const versions of groups.values()) {
    const game = versions.length === 1 ? versions[0] : pickVersion(versions, records);
    state.gameVersions.set(game, versions);
    shown.push(game);
  }
  return shown;
}

function versionsOf(game) {
  return state.gameVersions.get(game) || (game ? [game] : []);
}

// VERSIONS in the GAME MENU: this version stands for its group this session.
function chooseVersion(game) {
  state.groupChoice[versionInfo(game).key] = game.romPath;
  applySearch(el.searchInput.value || '', game.romPath, game.systemId);
  syncGameMenuGame();
  refreshActiveScreen();
}

function favoriteKeys() {
  try {
    return LobbyLibraryState.getFavoriteKeys();
  } catch (error) {
    return new Set();
  }
}

// The card's games after its filters, grouped (library.group), in the
// chosen order.
function listedGames() {
  const filters = listFilters();
  const favorites = filters.favorites ? favoriteKeys() : null;
  const games = activeFilterCount(filters)
    ? state.activeGames.filter((game) => gameMatchesFilters(game, filters, favorites))
    : state.activeGames;
  state.gameVersions = new Map();
  return sortedGames(effectiveSetting('library.group') === true ? groupedGames(games) : games);
}

// For going to a game of the card: filters that leave it out are cleared.
function clearFiltersHiding(romPath) {
  const filters = listFilters();
  const game = state.activeGames.find((entry) => entry.romPath === romPath);
  if (!game || !activeFilterCount(filters)) return;
  if (!gameMatchesFilters(game, filters, filters.favorites ? favoriteKeys() : null)) delete state.listFilters[currentCardId()];
}

// A remembered or chosen version that another version stands for: it
// becomes its group's version, so a restore finds it.
function preferVersion(romPath, systemId = null) {
  const matches = (game) => game.romPath === romPath && (!systemId || game.systemId === systemId);
  for (const versions of state.gameVersions.values()) {
    const version = versions.find(matches);
    if (version && versions.length > 1) {
      state.groupChoice[versionInfo(version).key] = version.romPath;
      return true;
    }
  }
  return false;
}

// shownCount: the rows a search leaves (null without a search).
function listTitle(listedCount, shownCount = null) {
  const total = state.activeGames.length;
  if (activeFilterCount()) return `FILTERED · ${shownCount ?? listedCount} / ${total}`;
  if (shownCount !== null) return `${shownCount} / ${total} ${total === 1 ? 'GAME' : 'GAMES'}`;
  return `${total} ${total === 1 ? 'GAME' : 'GAMES'}`;
}

// ---------- changing the list ----------

// Lists the card again after a sort or filter change, keeping the search
// and (when it is still listed) the selected game. Nothing happens while the
// card is loading or shows a load error.
function refreshList() {
  if (state.activeLoadSource === null || state.activeLoadSource === 'error') return;
  applySearch(el.searchInput.value || '');
  syncGameMenuGame();
  refreshActiveScreen();
}

function setListFilter(id, value) {
  const cardId = currentCardId();
  if (!cardId) return;
  const next = { ...listFilters() };
  if (value === null || value === false || value === undefined) delete next[id];
  else next[id] = value;
  if (Object.keys(next).length) state.listFilters[cardId] = next;
  else delete state.listFilters[cardId];
  refreshList();
}

function clearListFilters() {
  delete state.listFilters[currentCardId()];
  refreshList();
}

// ---------- A–Z ----------

function gameInitial(game) {
  const match = String(game?.name || '').toLowerCase().match(/[a-z0-9]/);
  return match ? match[0] : '';
}

// The next listed game (after the selected one, wrapping) whose name starts
// with the letter; a digit finds any game starting with a digit. Repeated
// presses walk through the games of that letter.
function jumpToLetter(letter) {
  const games = state.filteredGames;
  const wanted = String(letter || '').toLowerCase();
  if (games.length === 0 || !/^[a-z0-9]$/.test(wanted)) return false;
  const digit = /[0-9]/.test(wanted);
  const matches = (game) => (digit ? /[0-9]/.test(gameInitial(game)) : gameInitial(game) === wanted);
  const start = games.indexOf(state.activeGame);
  for (let step = 1; step <= games.length; step++) {
    const index = (start + step + games.length) % games.length;
    if (!matches(games[index])) continue;
    if (games[index] !== state.activeGame) {
      selectGame(games[index], state.systemGeneration);
      // The found game heads the view, so the games after it show.
      scrollListToIndex(index, true);
    }
    return true;
  }
  return false;
}

// ---------- holding ↑ ↓: jumps by letter ----------

// The first HELD_JUMP_AFTER_MS of a held ↑ ↓ move a row as usual; after that
// each step jumps to the next group (a letter, a year, 1 % of the list),
// HELD_JUMP_EVERY_MS apart, with the group shown large over a dimmed list.
// A list of HELD_JUMP_MIN_GAMES or fewer (the one on screen, after a
// search) only moves by rows: holding reaches its end soon enough.
const HELD_JUMP_MIN_GAMES = 250;
const HELD_JUMP_AFTER_MS = 1200;
const HELD_JUMP_EVERY_MS = 250;
const HELD_JUMP_LABEL_MS = 600;
const HELD_JUMP_PERCENT = 0.01;
const heldMove = { direction: 0, since: 0, lastJump: 0, label: '', labelTimer: null };

// The letter a jump shows for a game: A–Z, # for any other.
function jumpInitial(game) {
  const first = gameInitial(game);
  return /[a-z]/.test(first) ? first.toUpperCase() : '#';
}

// What a jump groups by under the sort: a game's group key, or null for
// steps of 1 % of the list. Games without a year come last, by name. LIST ORDER on the history cards is by play, not
// by name.
function heldJumpGrouping(sort = effectiveSetting('list.sort') || 'default', cardId = currentCardId()) {
  if (sort === 'name') return jumpInitial;
  if (sort === 'default') {
    const byPlay = Object.hasOwn(COLLECTION_HISTORY_MODES, cardId) && cardId !== 'auto-favorites';
    return byPlay ? null : jumpInitial;
  }
  if (sort === 'year') return (game) => String(gameYear(game) ?? jumpInitial(game));
  return null;
}

// Where a jump from index lands (delta 1 or -1) and its label. A jump moves
// at least `page` games, so a list in no order of its own still goes fast.
function heldJumpTarget(games, index, delta, page, keyOf) {
  const last = games.length - 1;
  if (games.length === 0 || index < 0) return null;
  let target;
  if (!keyOf) {
    const step = Math.max(page, Math.ceil(games.length * HELD_JUMP_PERCENT));
    target = Math.max(0, Math.min(last, index + delta * step));
    return { index: target, label: `${Math.round(last ? (target / last) * 100 : 100)}%` };
  }
  if (delta > 0) {
    const key = keyOf(games[index]);
    let next = index + 1;
    while (next <= last && keyOf(games[next]) === key) next += 1;
    target = Math.min(last, Math.max(next, index + page));
  } else {
    // The start of this group, or of the previous one when already there.
    const startOf = (at) => {
      const key = keyOf(games[at]);
      while (at > 0 && keyOf(games[at - 1]) === key) at -= 1;
      return at;
    };
    let start = startOf(index);
    if (start === index && index > 0) start = startOf(index - 1);
    target = Math.max(0, Math.min(start, index - page));
  }
  return { index: target, label: keyOf(games[target]) };
}

// What shows over the list for the game a jump found: its group, or under
// RATING its rating out of 5 (a percentage there read as one), or the letter
// of one without: they come last, by name. The steps stay 1 % of the list:
// thousands of games may share a rating.
function heldJumpLabel(jump, games, sort = effectiveSetting('list.sort') || 'default') {
  if (sort !== 'rating') return { text: jump.label, star: false };
  const game = games[jump.index];
  const rating = Number(game?.rating) || 0;
  if (rating <= 0) return { text: jumpInitial(game), star: false };
  return { text: Math.min(5, rating <= 1 ? rating * 5 : rating).toFixed(1), star: true };
}

function showHeldJumpLabel({ text, star = false }) {
  heldMove.label = text;
  clearTimeout(heldMove.labelTimer);
  const sidebar = document.getElementById('es-sidebar');
  if (!sidebar) return;
  let label = document.getElementById('es-jump-label');
  if (!label) {
    label = document.createElement('div');
    label.id = 'es-jump-label';
    label.className = 'es-jump-label';
    label.setAttribute('aria-hidden', 'true');
    sidebar.appendChild(label);
  }
  // The veil covers the list only: the title and the search box stay clear.
  const list = el.sidebarList;
  Object.assign(label.style, {
    left: `${list.offsetLeft || 0}px`,
    top: `${list.offsetTop || 0}px`,
    width: `${list.offsetWidth || 0}px`,
    height: `${list.offsetHeight || 0}px`,
  });
  label.textContent = text;
  if (star) {
    const mark = document.createElement('span');
    mark.className = 'es-jump-star';
    mark.textContent = '★';
    label.appendChild(mark);
  }
  label.classList.toggle('is-long', star || [...text].length > 1);
  label.classList.add('visible');
  heldMove.labelTimer = setTimeout(() => {
    label.classList.remove('visible');
    heldMove.label = '';
  }, HELD_JUMP_LABEL_MS);
}

function selectGameAt(index, atTop = true) {
  const games = state.filteredGames;
  if (index < 0 || index >= games.length || games[index] === state.activeGame) return;
  selectGame(games[index], state.systemGeneration);
  playUiSound('move');
  scrollListToIndex(index, atTop);
}

// ↑ ↓ from the keyboard or the gamepad; repeat: the key is still held.
function heldVerticalAction(delta, repeat, now = Date.now()) {
  if (!repeat || heldMove.direction !== delta) {
    heldMove.direction = delta;
    heldMove.since = now;
    heldMove.lastJump = 0;
  }
  if (now - heldMove.since < HELD_JUMP_AFTER_MS || state.filteredGames.length <= HELD_JUMP_MIN_GAMES) {
    verticalAction(delta);
    return;
  }
  if (now - heldMove.lastJump < HELD_JUMP_EVERY_MS) return;
  heldMove.lastJump = now;
  const games = state.filteredGames;
  const page = gameListPageSize() * (state.gridColumns || 1);
  const jump = heldJumpTarget(games, games.indexOf(state.activeGame), delta, page, heldJumpGrouping());
  if (!jump) return;
  showHeldJumpLabel(heldJumpLabel(jump, games));
  // The found game heads the view going down, ends it going up.
  selectGameAt(jump.index, delta > 0);
}

// ---------- SEARCH ALL GAMES ----------

function searchAllGamesIndex() {
  return state.systems.findIndex((system) => system.id === 'auto-allgames');
}

function searchAllGamesAvailable(query) {
  return !!String(query || '').trim() && currentCardId() !== 'auto-allgames' && searchAllGamesIndex() >= 0;
}

// A search that found nothing on this card runs on ALL GAMES.
function searchAllGames(query = el.searchInput.value) {
  if (!searchAllGamesAvailable(query)) return false;
  renderSystem(searchAllGamesIndex(), { query: query.trim() });
  return true;
}

// ---------- the grid (Phase 7.3c search grid, 7.3d grid view) ----------

// The card's list can be a grid of artwork tiles: always with list.view
// GRID, with AUTO when enough of its games name artwork, and whenever a
// search leaves as many games as fit (ui.searchGrid). 3 columns, more when
// the sidebar has room for wider ones, 2 on a narrow one; a tile is a 4:3
// picture with the name and tags under it.
const GRID_VIEW_ARTWORK_SHARE = 0.7;
const SEARCH_GRID_GAP = 10;
const SEARCH_GRID_CAPTION = 44;
const SEARCH_GRID_PADDING = 24;
// From 4 columns on a tile is at least this wide: 9 % of the window, between
// 165 and 230 pixels, so it grows with the window too.
const wideGridTile = () => Math.min(230, Math.max(165, (window.innerWidth || 0) * 0.09));

// { columns, capacity } for the sidebar as it is laid out now (3 × 3 before
// it has a layout).
function searchGridLayout() {
  const width = el.sidebarList.clientWidth;
  const height = el.sidebarList.clientHeight;
  if (!(width > 0 && height > 0)) return { columns: 3, capacity: 9 };
  const inner = width - SEARCH_GRID_PADDING;
  const columns = inner >= 420
    ? Math.max(3, Math.floor((inner + SEARCH_GRID_GAP) / (wideGridTile() + SEARCH_GRID_GAP)))
    : inner >= 240 ? 2 : 0;
  if (!columns) return { columns: 0, capacity: 0 };
  const tile = (inner - SEARCH_GRID_GAP * (columns - 1)) / columns;
  const rows = Math.floor((height - SEARCH_GRID_PADDING + SEARCH_GRID_GAP) / (tile * 0.75 + SEARCH_GRID_CAPTION + SEARCH_GRID_GAP));
  return { columns, capacity: columns * Math.max(0, rows) };
}

// The columns of the grid for this search and result count, or 0 (a list).
function searchGridColumns(query, count) {
  if (!String(query || '').trim() || count === 0 || effectiveSetting('ui.searchGrid') === false) return 0;
  const { columns, capacity } = searchGridLayout();
  return count <= capacity ? columns : 0;
}

// list.view for the card on show: a system card may have its own value
// (THIS SYSTEM); a collection card follows the global one.
function cardListView() {
  const card = state.systems[state.currentIndex];
  return effectiveSetting('list.view', card && !isCollectionCard(card) ? card.id : null) || 'auto';
}

// AUTO: a grid when at least 70 % of the card's games name artwork.
function cardWantsGrid() {
  const view = cardListView();
  if (view !== 'auto') return view === 'grid';
  const games = state.activeGames;
  if (games.length === 0) return false;
  return games.filter(gameArtwork).length / games.length >= GRID_VIEW_ARTWORK_SHARE;
}

// { columns, mode } of the list to draw: the card's grid view, else the
// search grid, else the list (columns 0).
function listLayout(query, count) {
  state.layoutColumns = searchGridLayout().columns;
  if (count > 0 && cardWantsGrid()) {
    const { columns } = searchGridLayout();
    if (columns) return { columns, mode: 'view' };
  }
  const columns = searchGridColumns(query, count);
  return { columns, mode: columns ? 'search' : null };
}

function gameArtwork(game) {
  return game.thumbnail || game.image || game.marquee || null;
}

function createGameTile(game, index, onActivate, tag = null) {
  const tile = document.createElement('div');
  tile.className = 'es-game-row es-game-tile';
  tile.id = `es-game-option-${state.systemGeneration}-${index}`;
  tile.setAttribute('role', 'option');
  tile.setAttribute('aria-selected', 'false');
  tile.setAttribute('tabindex', '-1');
  const placeholder = () => {
    const box = document.createElement('div');
    box.className = 'es-game-tile-placeholder';
    box.textContent = game.name;
    return box;
  };
  const art = gameArtwork(game);
  if (art) {
    const image = document.createElement('img');
    image.className = 'es-game-tile-art';
    image.alt = '';
    image.loading = 'lazy';
    image.src = encodeUrlPath(art);
    image.onerror = () => image.replaceWith?.(placeholder());
    tile.appendChild(image);
  } else {
    tile.appendChild(placeholder());
  }
  const name = document.createElement('div');
  name.className = 'es-game-tile-name';
  name.textContent = game.name;
  tile.appendChild(name);
  if (tag) {
    const tags = document.createElement('div');
    tags.className = 'es-game-tile-tag';
    tags.textContent = tag;
    tile.appendChild(tags);
  }
  tile.title = tag ? `${game.name} · ${tag}` : game.name;
  tile.addEventListener('click', () => {
    onActivate();
    playUiSound('move');
  });
  return tile;
}

// The grid follows the sidebar's size: when the columns that fit change (a
// resize, a hidden tab shown, the window's first layout), the list is drawn
// again, keeping the search and the selection.
function relayoutList() {
  if (!state.activeLoadSource || state.activeLoadSource === 'error') return false;
  if (searchGridLayout().columns === state.layoutColumns) return false;
  applySearch(el.searchInput.value || '');
  return true;
}

let listRelayoutTimer = null;
function scheduleListRelayout() {
  clearTimeout(listRelayoutTimer);
  listRelayoutTimer = setTimeout(() => {
    // Same columns: a virtual list measures its rows again (a tile's height
    // follows the sidebar's width) and draws the rows now in view.
    if (!relayoutList() && listView.virtual) remeasureListRows();
  }, 100);
}
if (typeof window.ResizeObserver === 'function') {
  new window.ResizeObserver(scheduleListRelayout).observe(el.sidebarList);
} else {
  window.addEventListener?.('resize', scheduleListRelayout);
}
