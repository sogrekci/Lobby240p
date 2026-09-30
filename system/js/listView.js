// The game list as the user arranges it (Phase 7.2): the sort (list.sort,
// one global setting), the card's filters (kept per card for the session),
// A–Z jumps and SEARCH ALL GAMES. applySearch (systemView.js) lists
// listedGames() and searches within them; the GAME MENU's LIST section
// (gameMenu.js) changes them.

const LIST_FILTERS = Object.freeze([
  { id: 'genre', label: 'GENRE', field: 'genre', help: 'Only games of this genre (as the gamelist names it).' },
  { id: 'players', label: 'PLAYERS', field: 'players', help: 'Only games for this number of players (as the gamelist names it).' },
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
  const value = game?.[filter.field];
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

function gameMatchesFilters(game, filters) {
  for (const [id, value] of Object.entries(filters)) {
    const filter = LIST_FILTERS.find((candidate) => candidate.id === id);
    if (!filter) continue;
    if (filter.boolean) {
      let favorite = false;
      try {
        favorite = LobbyLibraryState.isFavorite(game.systemId, game.romPath);
      } catch (error) {
        favorite = false;
      }
      if (!favorite) return false;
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

// The card's games after its filters, in the chosen order.
function listedGames() {
  const filters = listFilters();
  const games = activeFilterCount(filters)
    ? state.activeGames.filter((game) => gameMatchesFilters(game, filters))
    : state.activeGames;
  return sortedGames(games);
}

function listTitle(listedCount) {
  const total = state.activeGames.length;
  return activeFilterCount()
    ? `FILTERED · ${listedCount} / ${total}`
    : `${total} ${total === 1 ? 'GAME' : 'GAMES'}`;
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
      el.sidebarList.children[index]?.scrollIntoView?.({ block: 'nearest' });
    }
    return true;
  }
  return false;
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
