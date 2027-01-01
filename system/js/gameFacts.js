// What is known about a game beyond its gamelist (1.2): the server recognises
// the files (POST /api/recognize) and its genre and players join the
// gamelist's. The gamelist's own fields stay as they are; the answer is kept
// beside them in game.facts ({ genre, players, recognized }). The games of a system are
// asked about once, in the background, when a list with them first opens.

const RECOGNIZE_CHUNK = 500;

// The game's genre, one of LobbyGenres.NAMES, or null: what the LIST filter
// compares.
function gameGenre(game) {
  return LobbyGenres.chooseGenre(game?.genre, game?.facts?.genre);
}

// As shown: the gamelist's own words first.
function gameGenreText(game) {
  return game?.genre || game?.facts?.genre || null;
}

function gamePlayersText(game) {
  const players = game?.facts?.players;
  return game?.players || (players ? (players > 1 ? `1-${players}` : '1') : null);
}

// The most players a game is for, 0 when not known ("1-4" and "4" are 4).
function gameMostPlayers(game) {
  return Math.max(0, ...(String(gamePlayersText(game) || '').match(/\d+/g) || []).map(Number));
}

async function requestGameFacts(paths) {
  const response = await fetch('/api/recognize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  const result = await readJsonResponse(response, 'Game recognition');
  const games = result?.games;
  if (!games || typeof games !== 'object' || Array.isArray(games)) {
    throw createLoadError('shape', 'Game recognition returned an unexpected response');
  }
  return result;
}

// Asks about a loaded system's games. A failure only leaves the gamelist's
// own genres; the next list with them asks again.
// entry.files is for LIBRARY HEALTH: how many of them have game data to be
// recognised by, and how many a cloud folder has not downloaded.
async function recognizeSystemEntry(entry) {
  const games = entry.games.filter((game) => typeof game?.romPath === 'string' && !isDemoRomPath(game.romPath));
  const files = { withData: 0, notDownloaded: 0 };
  for (let i = 0; i < games.length; i += RECOGNIZE_CHUNK) {
    const chunk = games.slice(i, i + RECOGNIZE_CHUNK);
    const answer = await requestGameFacts(chunk.map((game) => game.romPath));
    files.withData += answer.withData || 0;
    files.notDownloaded += answer.notDownloaded || 0;
    for (const game of chunk) {
      const facts = answer.games[game.romPath];
      // By its title alone a game has a genre, but it is not identified.
      if (facts) game.facts = { genre: facts.genre || null, players: facts.players || null, recognized: facts.by !== 'title' };
    }
  }
  entry.files = files;
}

// The entries of the games' systems that are not recognised yet.
function unrecognizedEntries(games) {
  return [...new Set(games.map((game) => game?.systemId))]
    .map((systemId) => state.cache[systemId])
    .filter((entry) => Array.isArray(entry?.games) && entry.games.length > 0 && entry.recognition !== 'done');
}

// Recognises the games' systems, one after another; one being asked about
// already is waited for. entry.recognition is its promise, then 'done', or
// null after a failure. Never throws.
async function recognizeSystemsOf(games) {
  const entries = unrecognizedEntries(games);
  for (const entry of entries) {
    entry.recognition ||= recognizeSystemEntry(entry).then(() => {
      entry.recognition = 'done';
    }, (error) => {
      entry.recognition = null;
      console.warn('Games could not be recognised:', error);
    });
    await entry.recognition;
  }
  return entries.length > 0;
}

// In the background, for the list on screen; then what shows a genre or
// players is drawn again.
async function recognizeListedGames(games = state.activeGames) {
  if (await recognizeSystemsOf(games)) showGameFacts();
}

// A filtered list may have other games now; anything else only shows more
// about the same ones, and the preview plays on.
function showGameFacts() {
  const filters = listFilters();
  if (filters.genre || filters.players) {
    refreshList();
    return;
  }
  if (state.activeGame) renderGameMeta(state.activeGame);
  if (isScreenOpen('game-menu')) refreshActiveScreen();
}
