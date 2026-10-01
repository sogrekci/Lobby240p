// Play statistics (Phase 7.3b), derived from the library state's records
// and the current library; nothing extra is stored. Pure functions, shared
// with the tests; statisticsView.js draws the result in SETTINGS.

(function exposeLibraryStatistics(root, factory) {
  'use strict';

  const libraryState = typeof module === 'object' && module.exports
    ? require('./libraryState')
    : root?.LobbyLibraryState;
  const api = factory(libraryState);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyLibraryStatistics = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createLibraryStatisticsApi(libraryState) {
  'use strict';

  const TOP_GAMES = 10;

  function previousMonthKey(timestamp) {
    const date = new Date(timestamp);
    return libraryState.monthKey(new Date(date.getFullYear(), date.getMonth() - 1, 1).getTime());
  }

  function fileName(romPath) {
    return String(romPath || '').split('/').pop().replace(/\.[^.]+$/, '');
  }

  // records: the library state's game records; games: the current library
  // ({ systemId, romPath, name }); now: the time "this month" is taken from.
  function deriveStatistics(records, games, now = Date.now()) {
    const names = new Map((games || []).map((game) => [`${game.systemId}\0${game.romPath}`, game.name]));
    const played = (records || []).filter((record) => Number.isSafeInteger(record?.playCount) && record.playCount > 0);
    const thisMonth = libraryState.monthKey(now);
    const lastMonth = previousMonthKey(now);
    const month = (key) => {
      const total = { key, plays: 0, seconds: 0 };
      for (const record of played) {
        const entry = record.months?.[key];
        if (!entry) continue;
        total.plays += entry[0];
        total.seconds += entry[1];
      }
      return total;
    };
    const since = played.flatMap((record) => Object.keys(record.months || {})).sort()[0] || null;

    const systems = new Map();
    for (const record of played) {
      const system = systems.get(record.systemId) || { systemId: record.systemId, seconds: 0, plays: 0 };
      system.seconds += record.playTime || 0;
      system.plays += record.playCount;
      systems.set(record.systemId, system);
    }

    const entries = played.map((record) => ({
      systemId: record.systemId,
      romPath: record.romPath,
      name: names.get(`${record.systemId}\0${record.romPath}`) || fileName(record.romPath),
      seconds: record.playTime || 0,
      plays: record.playCount,
      lastPlayed: record.lastPlayed || 0,
    }));
    // The library counts its entries (as the lists show them); an entry is
    // played when its ROM has plays.
    const playedKeys = new Set(played.map((record) => `${record.systemId}\0${record.romPath}`));
    const libraryGames = games || [];
    const playedInLibrary = libraryGames.filter((game) => playedKeys.has(`${game.systemId}\0${game.romPath}`)).length;

    return {
      totals: {
        seconds: entries.reduce((sum, entry) => sum + entry.seconds, 0),
        plays: entries.reduce((sum, entry) => sum + entry.plays, 0),
        gamesPlayed: entries.length,
        favorites: (records || []).filter((record) => record?.favorite === true).length,
      },
      library: {
        games: libraryGames.length,
        played: playedInLibrary,
        neverPlayed: libraryGames.length - playedInLibrary,
      },
      months: { since, thisMonth: month(thisMonth), lastMonth: month(lastMonth) },
      systems: [...systems.values()].sort((a, b) => b.seconds - a.seconds || b.plays - a.plays ||
        (a.systemId < b.systemId ? -1 : 1)),
      topByTime: entries.filter((entry) => entry.seconds > 0)
        .sort((a, b) => b.seconds - a.seconds || b.lastPlayed - a.lastPlayed).slice(0, TOP_GAMES),
      topByPlays: entries.slice()
        .sort((a, b) => b.plays - a.plays || b.lastPlayed - a.lastPlayed).slice(0, TOP_GAMES),
    };
  }

  return Object.freeze({ TOP_GAMES, deriveStatistics, previousMonthKey });
}));
