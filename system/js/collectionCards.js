// Collection cards (Phase 7.1): virtual "systems" in the carousel whose
// games come from every system, browsed like any console. They are entries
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

function collectionCardFor(cardId) {
  return COLLECTION_CARDS.find((card) => card.id === cardId) || null;
}

// The carousel entries of the cards. The theme's metadata names them where
// it has a file; the built-in label covers the others.
function collectionCardEntries() {
  for (const card of COLLECTION_CARDS) setFallbackSystemLabel(card.id, card.label);
  return COLLECTION_CARDS.map((card) => ({ id: card.id, collection: true, hasGames: true }));
}

// A game's source system in a collection row and on the badges.
function systemTag(systemId) {
  return String(systemId || '').toUpperCase();
}

function compareGameNames(a, b) {
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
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
  } else if (COLLECTION_HISTORY_MODES[cardId]) {
    const selected = LobbyLibraryDiscovery.deriveRecordedGames(COLLECTION_HISTORY_MODES[cardId], records);
    games = (await resolveRecordedDiscovery(selected)).map((entry) => entry.game);
    if (cardId === 'auto-favorites') games.sort(compareGameNames);
    if (cardId === 'auto-lastplayed') games = games.slice(0, LAST_PLAYED_LIMIT);
  }
  return { games, source: 'collection', error: null };
}
