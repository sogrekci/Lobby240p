// Collection cards (Phase 7.1): virtual "systems" in the carousel whose
// games come from every system, browsed like any console. SURPRISE, the other
// library-wide pick, lives here too. They are entries
// of state.systems marked `collection: true`; each loaded game keeps its own
// system (game.systemId), which PLAY, BIOS, settings and saves follow
// (activeGameSystemId). A card's list is derived again on every visit, so it
// shows the play history and Favorites as they are now.

const COLLECTION_CARDS = Object.freeze([
  { id: 'auto-allgames', label: 'All Games', wholeLibrary: true, empty: 'NO PLAYABLE GAMES WERE FOUND.' },
  { id: 'auto-favorites', label: 'Favorites', empty: 'NO FAVORITES YET — MARK A GAME WITH ☆ (F).' },
  { id: 'auto-lastplayed', label: 'Last Played', empty: 'NO PLAYS YET — LAUNCH A GAME FIRST.' },
  { id: 'auto-mostplayed', label: 'Most Played', empty: 'NO PLAY HISTORY YET — LAUNCH A GAME FIRST.' },
  { id: 'auto-neverplayed', label: 'Never Played', wholeLibrary: true, empty: 'EVERY GAME HAS BEEN PLAYED.' },
  {
    id: 'auto-forgotten',
    label: 'Forgotten',
    empty: `NO FORGOTTEN GAMES — NOTHING IS OLDER THAN ${LobbyLibraryDiscovery.FORGOTTEN_DAYS} DAYS.`,
  },
].map(Object.freeze));

// The genre cards (1.2): the genres with the most games, and the games for two
// or more players. One setting shows them all (collections.show.genres); the
// other genres are in the LIST filter only. The ids are the theme's logos.
const GENRE_CARDS = Object.freeze([
  { id: 'auto-action', label: 'Action', genre: 'Action' },
  { id: 'auto-adventure', label: 'Adventure', genre: 'Adventure' },
  { id: 'auto-beatemup', label: "Beat'em Up", genre: "Beat'em Up" },
  { id: 'auto-fight', label: 'Fighting', genre: 'Fighting' },
  { id: 'auto-platform', label: 'Platform', genre: 'Platform' },
  { id: 'auto-puzzle', label: 'Puzzle', genre: 'Puzzle' },
  { id: 'auto-racedriving', label: 'Racing', genre: 'Racing' },
  { id: 'auto-roleplayings', label: 'Role-Playing', genre: 'Role-playing (RPG)' },
  { id: 'auto-shootemup', label: "Shoot'em Up", genre: "Shoot'em Up" },
  { id: 'auto-shooter', label: 'Shooter', genre: 'Shooter' },
  { id: 'auto-sports', label: 'Sports', genre: 'Sports' },
  { id: 'auto-strategy', label: 'Strategy', genre: 'Strategy' },
  { id: 'auto-at2players', label: '2+ Players', genre: null, empty: 'NO GAMES FOR TWO OR MORE PLAYERS WERE FOUND.' },
].map((card) => Object.freeze({ wholeLibrary: true, empty: 'NO GAMES OF THIS GENRE WERE FOUND.', ...card })));

function genreCardFor(cardId) {
  return GENRE_CARDS.find((card) => card.id === cardId) || null;
}

// The derivation (libraryDiscovery.js) behind each history card.
const COLLECTION_HISTORY_MODES = Object.freeze({
  'auto-favorites': 'favorites',
  'auto-lastplayed': 'recent',
  'auto-mostplayed': 'most-played',
  'auto-forgotten': 'forgotten',
});

const LAST_PLAYED_LIMIT = 50;

// Folder names a real system cannot use: they belong to the cards (and to
// custom collections later). Such a folder is left out of the carousel and
// reported in LIBRARY HEALTH.
function isReservedCardId(systemId) {
  return typeof systemId === 'string' && /^(auto|custom)-/i.test(systemId);
}

// A custom collection (Phase 7.2b) is the card `custom-<id>`.
const CUSTOM_CARD_PREFIX = 'custom-';

function customCollectionFor(cardId) {
  if (!String(cardId || '').startsWith(CUSTOM_CARD_PREFIX)) return null;
  return LobbyCustomCollections.findCollection(state.customCollections.doc, cardId.slice(CUSTOM_CARD_PREFIX.length));
}

function collectionCardFor(cardId) {
  const custom = customCollectionFor(cardId);
  if (custom) {
    return { id: cardId, label: custom.name, custom: true, empty: 'NO GAMES YET — ADD ONE IN ITS GAME MENU (G → COLLECTIONS).' };
  }
  return COLLECTION_CARDS.find((card) => card.id === cardId) || genreCardFor(cardId);
}

// The cards' names are their own; the theme's metadata is not asked for
// them (it has no file for Most Played and Forgotten).
function registerCollectionCardLabels() {
  for (const card of [...COLLECTION_CARDS, ...GENRE_CARDS]) setFallbackSystemLabel(card.id, card.label);
}

// A game's source system in a collection row and on the badges.
function systemTag(systemId) {
  return String(systemId || '').toUpperCase();
}

// (One collator: localeCompare makes its own for each pair.)
const gameNameOrder = new Intl.Collator('en', { sensitivity: 'base' });
function compareGameNames(a, b) {
  return gameNameOrder.compare(a.name, b.name) ||
    (a.systemId < b.systemId ? -1 : a.systemId > b.systemId ? 1 : 0) ||
    (a.romPath < b.romPath ? -1 : a.romPath > b.romPath ? 1 : 0);
}

// Every game of every playable system (loading the systems not loaded yet).
async function playableLibraryGames() {
  const systems = librarySystems().filter((system) => !!getSystemInfo(system.id).core);
  const loaded = await Promise.all(systems.map(async (system) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return [];
      return entry.games.filter((game) => game && typeof game.romPath === 'string' && game.romPath.length > 0);
    } catch (error) {
      return [];
    }
  }));
  return loaded.flat();
}

// A card's games as a system entry ({ games, source, error }), in the card's
// order. Games that are no longer in the library are left out.
async function loadCollectionGames(cardId) {
  const records = libraryRecords();
  let games = [];
  if (cardId === 'auto-allgames') {
    games = (await playableLibraryGames()).sort(compareGameNames);
  } else if (cardId === 'auto-neverplayed') {
    const candidates = (await playableLibraryGames())
      .map((game) => ({ systemId: game.systemId, romPath: game.romPath, game }));
    games = LobbyLibraryDiscovery.deriveNeverPlayed(candidates, records)
      .map((candidate) => candidate.game)
      .sort(compareGameNames);
  } else if (genreCardFor(cardId)) {
    const { genre } = genreCardFor(cardId);
    const library = await playableLibraryGames();
    await recognizeSystemsOf(library);
    games = library.filter((game) => (genre ? gameGenre(game) === genre : gameMostPlayers(game) > 1)).sort(compareGameNames);
  } else if (customCollectionFor(cardId)) {
    const members = customCollectionFor(cardId).games.map(([systemId, romPath]) => ({ systemId, romPath }));
    games = (await resolveRecordedGames(members)).map((entry) => entry.game).sort(compareGameNames);
  } else if (COLLECTION_HISTORY_MODES[cardId]) {
    const selected = LobbyLibraryDiscovery.deriveRecordedGames(COLLECTION_HISTORY_MODES[cardId], records);
    games = (await resolveRecordedGames(selected)).map((entry) => entry.game);
    if (cardId === 'auto-favorites') games.sort(compareGameNames);
    if (cardId === 'auto-lastplayed') games = games.slice(0, LAST_PLAYED_LIMIT);
  }
  return { games, source: 'collection', error: null };
}

// ---------- the carousel ----------

// Every entry the carousel can hold, in order: the cards before or after the
// real systems (collections.position), among which the cards of folders that
// are not there have their places (libraryFoldersView.js).
function carouselOrder(systems) {
  const shelf = withGoneCards(systems);
  const cards = [
    ...COLLECTION_CARDS.map((card) => ({ id: card.id, collection: true, hasGames: true })),
    // The custom collections follow the automatic cards, named as the user
    // named them.
    ...state.customCollections.doc.collections.map((collection) => {
      const id = `${CUSTOM_CARD_PREFIX}${collection.id}`;
      setFallbackSystemLabel(id, collection.name);
      return { id, collection: true, custom: true, hasGames: true };
    }),
    ...GENRE_CARDS.map((card) => ({ id: card.id, collection: true, hasGames: true })),
  ];
  return effectiveSetting('collections.position') === 'end' ? [...shelf, ...cards] : [...cards, ...shelf];
}

// Known without loading any game list: the library state tells whether a
// history card or Favorites has a game of a playable system; ALL GAMES,
// NEVER PLAYED and the genre cards count as full while a playable system
// exists (knowing that one of them is empty would need every system loaded).
function collectionCardKnownEmpty(cardId, systems, records) {
  const playable = new Set(systems.filter((system) => !!getSystemInfo(system.id).core).map((system) => system.id));
  if (playable.size === 0) return true;
  const custom = customCollectionFor(cardId);
  if (custom) return !custom.games.some(([systemId]) => playable.has(systemId));
  const mode = COLLECTION_HISTORY_MODES[cardId];
  if (!mode) return false;
  return !LobbyLibraryDiscovery.deriveRecordedGames(mode, records).some((record) => playable.has(record.systemId));
}

function collectionCardShown(cardId, systems, records) {
  // collections.show.<name> covers the automatic cards; a custom collection
  // goes away by deleting it. The genre cards share one setting.
  const name = genreCardFor(cardId) ? 'genres' : cardId.slice('auto-'.length);
  if (!customCollectionFor(cardId) && effectiveSetting(`collections.show.${name}`) === false) return false;
  return effectiveSetting('collections.hideEmpty') === false || !collectionCardKnownEmpty(cardId, systems, records);
}

// The carousel as the settings, Favorites and play history make it now.
function buildCarousel(systems = librarySystems()) {
  const records = libraryRecords();
  return carouselOrder(systems)
    .filter((entry) => !isCollectionCard(entry) || collectionCardShown(entry.id, systems, records));
}

// The index of the entry `delta` steps (±1) from the current one after
// rebuilding the carousel. A card that was hidden meanwhile is stepped over;
// the current card itself may have gone (its last Favorite removed).
function stepCarousel(delta) {
  const currentId = state.systems[state.currentIndex]?.id;
  const systems = librarySystems();
  const order = carouselOrder(systems);
  state.systems = buildCarousel(systems);
  let position = Math.max(0, order.findIndex((entry) => entry.id === currentId));
  for (let step = 0; step < order.length; step++) {
    position = (position + delta + order.length) % order.length;
    const index = state.systems.findIndex((entry) => entry.id === order[position].id);
    if (index >= 0) return index;
  }
  return 0;
}

// A changed collections.* setting: the carousel is rebuilt at once; when the
// shown card went, the first real system opens.
function applyCarouselSettings() {
  if (!state.collectionCarousel) return;
  const currentId = state.systems[state.currentIndex]?.id;
  state.systems = buildCarousel();
  const index = state.systems.findIndex((entry) => entry.id === currentId);
  if (index >= 0) state.currentIndex = index;
  else renderSystem(Math.max(0, state.systems.findIndex((entry) => !isCollectionCard(entry))));
}

// ---------- library records ----------

function libraryRecords() {
  try {
    return Object.values(LobbyLibraryState.load()?.games || {});
  } catch (error) {
    return [];
  }
}

// The current games behind history records: removed games, systems and
// systems without a core are left out (their records stay).
// Each system's list is read and walked once, however many records it has.
async function resolveRecordedGames(records) {
  const wanted = new Set(records.map((record) => record.systemId));
  const gamesOf = new Map(); // system id -> Map of its games by ROM path
  await Promise.all(librarySystems().filter((system) => wanted.has(system.id) && getSystemInfo(system.id).core).map(async (system) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return;
      const byPath = new Map();
      for (const game of entry.games) {
        if (!byPath.has(game.romPath)) byPath.set(game.romPath, game);
      }
      gamesOf.set(system.id, byPath);
    } catch (error) {
      // Left out.
    }
  }));
  return records.map((record) => {
    const game = gamesOf.get(record.systemId)?.get(record.romPath);
    return game ? { record, game, info: getSystemInfo(record.systemId) } : null;
  }).filter(Boolean);
}

// ---------- SURPRISE ----------

function pickSurpriseCandidate(candidates, currentIdentity = null, random = Math.random) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let pool = candidates;
  if (candidates.length > 1 && currentIdentity) {
    const withoutCurrent = candidates.filter((candidate) => !(
      candidate.systemId === currentIdentity.systemId &&
      candidate.game?.romPath === currentIdentity.romPath
    ));
    if (withoutCurrent.length > 0) pool = withoutCurrent;
  }

  let value = 0;
  try {
    const candidateValue = Number(random());
    if (Number.isFinite(candidateValue)) value = candidateValue;
  } catch (error) {
    value = 0;
  }
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(value * pool.length)));
  return pool[index];
}

async function surpriseMe(random = Math.random) {
  if (state.systems.length === 0) {
    showStatus('NOTHING TO SURPRISE YOU WITH — THE ROM SHELVES ARE EMPTY.', { scope: 'surprise' });
    return null;
  }

  const previousSelection = state.activeGame?.romPath
    ? { systemId: activeGameSystemId(), romPath: state.activeGame.romPath }
    : LobbyLibraryState.getSelection();

  // Surprise is a normal library navigation owner. A system arrow or another
  // Surprise increments the same generation and wins.
  const generation = ++state.systemGeneration;
  hideStatus('system');
  hideStatus('bios');
  hideStatus('surprise');
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = null;
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  clearBiosCheck();
  el.sidebarTitle.textContent = 'SURPRISE';
  showListMessage('<p class="es-sidebar-hint">Shuffling the cartridges…</p>');
  clearGamePanel();

  const supportedSystems = state.systems
    .map((system, systemIndex) => ({ system, systemIndex, info: getSystemInfo(system.id) }))
    .filter(({ system, info }) => !isCollectionCard(system) && !isGoneCard(system) && !!info.core);

  const loaded = await Promise.all(supportedSystems.map(async ({ system, systemIndex }) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return [];
      return entry.games
        .filter((game) => game && typeof game.romPath === 'string' && game.romPath.length > 0)
        .map((game) => ({ systemId: system.id, systemIndex, game }));
    } catch (error) {
      return [];
    }
  }));

  if (generation !== state.systemGeneration) return null;
  const candidates = loaded.flat();
  const target = pickSurpriseCandidate(candidates, previousSelection, random);
  if (!target) {
    el.sidebarTitle.textContent = 'NO SURPRISE';
    showListMessage('<p class="es-sidebar-hint">No playable games were found.</p>');
    showStatus('NOTHING PLAYABLE TURNED UP — CHECK THE LIBRARY AND TRY AGAIN.', {
      scope: 'surprise',
    });
    return null;
  }

  hideStatus('surprise');
  renderSystem(target.systemIndex, { restoreRomPath: target.game.romPath, reveal: true });
  playUiSound('card');
  return target;
}

// X / R and the help bar.
function surpriseAction() {
  surpriseMe().catch((error) => {
    console.error('Surprise Me failed:', error);
    showStatus('THE SURPRISE MACHINE JAMMED — TRY AGAIN.', { scope: 'surprise' });
  });
}

// ---------- custom collections (settings/collections.json) ----------

// Loads the collections; a damaged file is reported and left alone (changes
// are then refused until it is fixed). Never throws.
async function loadCustomCollections() {
  const store = state.customCollections;
  try {
    const payload = await readJsonResponse(await fetch('/api/collections'), 'Collections request');
    store.readError = typeof payload?.readError === 'string' && payload.readError ? payload.readError : null;
    store.revision = typeof payload?.revision === 'string' ? payload.revision : null;
    store.doc = LobbyCustomCollections.normalizeDocument(payload?.collections) || LobbyCustomCollections.emptyDocument();
    if (store.readError) {
      showStatus(`COLLECTIONS FILE IS DAMAGED — ${whereToFix('SEE LIBRARY HEALTH.')}`, { scope: 'collections' });
    }
  } catch (error) {
    store.readError = 'Collections could not be loaded';
    console.warn('Collections unavailable:', error);
  }
  store.loaded = true;
}

// Applies a changed document at once (so quick changes build on each other)
// and saves it in order; a failed save says so and loads the file again.
// The returned chain resolves to true when this document was saved.
function saveCustomCollections(doc) {
  const store = state.customCollections;
  if (heldByRestart()) return store.saving.then(() => false);
  if (!tabGuard.isActive()) return store.saving.then(() => false); // a newer tab owns the file
  if (store.readError) {
    showStatus('COLLECTIONS CANNOT BE CHANGED — THE FILE IS DAMAGED OR UNREADABLE.', { scope: 'collections' });
    return store.saving.then(() => false);
  }
  store.doc = doc;
  store.saving = store.saving.then(async () => {
    try {
      const response = await fetch('/api/collections', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...revisionHeaders(store.revision) },
        body: JSON.stringify(doc),
      });
      if (response?.status === 412) {
        state.saveFailed = true;
        stopOnSaveConflict('Collections save');
        return false;
      }
      const saved = await readJsonResponse(response, 'Collections save');
      if (typeof saved?.revision === 'string') store.revision = saved.revision;
      hideStatus('collections');
      return true;
    } catch (error) {
      console.error('Collections could not be saved:', error);
      state.saveFailed = true;
      showStatus('COLLECTIONS COULD NOT BE SAVED — CHECK THE settings/ FOLDER.', { scope: 'collections' });
      await loadCustomCollections();
      refreshActiveScreen();
      return false;
    }
  });
  return store.saving;
}

const COLLECTION_ERRORS = Object.freeze({
  name: 'A COLLECTION NEEDS A NAME (UP TO 40 CHARACTERS).',
  exists: 'A COLLECTION WITH THIS NAME EXISTS ALREADY.',
  full: 'THERE ARE 100 COLLECTIONS ALREADY.',
  missing: 'THIS COLLECTION NO LONGER EXISTS.',
});

// Creates a collection with the game in it. Returns the id, or null.
function createCustomCollection(name, game = null) {
  const created = LobbyCustomCollections.createCollection(state.customCollections.doc, name);
  if (created.error) {
    showStatus(COLLECTION_ERRORS[created.error], { scope: 'collections', transient: true });
    return null;
  }
  const doc = game
    ? LobbyCustomCollections.setGameMember(created.doc, created.id, game.systemId, game.romPath, true)
    : created.doc;
  saveCustomCollections(doc);
  return created.id;
}

function renameCustomCollection(id, name) {
  const renamed = LobbyCustomCollections.renameCollection(state.customCollections.doc, id, name);
  if (renamed.error) {
    showStatus(COLLECTION_ERRORS[renamed.error], { scope: 'collections', transient: true });
    return false;
  }
  saveCustomCollections(renamed.doc);
  return true;
}

// The carousel after a collection was created, renamed or deleted; the
// shown card's name follows a rename.
function afterCustomCollectionsChanged() {
  applyCarouselSettings();
  const card = state.systems[state.currentIndex];
  if (card?.custom) {
    const { label } = getSystemInfo(card.id);
    el.systemLogoFallback.textContent = label;
    el.systemLogo.setAttribute('aria-label', label);
  }
}

function deleteCustomCollection(id) {
  saveCustomCollections(LobbyCustomCollections.deleteCollection(state.customCollections.doc, id));
}

function setCustomCollectionMember(id, game, member) {
  if (!game?.systemId || !game.romPath) return;
  saveCustomCollections(LobbyCustomCollections.setGameMember(state.customCollections.doc, id, game.systemId, game.romPath, member));
}
