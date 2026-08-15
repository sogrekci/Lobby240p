(function exposeLibraryDiscovery(root, factory) {
  'use strict';

  const libraryState = typeof module === 'object' && module.exports
    ? require('./libraryState')
    : root?.LobbyLibraryState;
  const api = factory(libraryState);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyLibraryDiscovery = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createLibraryDiscoveryApi(libraryState) {
  'use strict';

  const FORGOTTEN_DAYS = 90;
  const FORGOTTEN_THRESHOLD_MS = FORGOTTEN_DAYS * 24 * 60 * 60 * 1000;

  function recordKey(record) {
    return libraryState?.createGameKey?.(record?.systemId, record?.romPath) || null;
  }

  function compareKeys(a, b) {
    const keyA = recordKey(a) || '';
    const keyB = recordKey(b) || '';
    return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
  }

  function validHistory(record) {
    return !!recordKey(record) && Number.isSafeInteger(record.playCount) && record.playCount > 0 &&
      Number.isSafeInteger(record.lastPlayed) && record.lastPlayed >= 0;
  }

  function deriveRecordedGames(mode, records, now = Date.now()) {
    const safeRecords = Array.isArray(records) ? records.filter((record) => !!recordKey(record)) : [];
    if (mode === 'favorites') {
      return safeRecords.filter((record) => record.favorite === true).sort(compareKeys);
    }

    const played = safeRecords.filter(validHistory);
    if (mode === 'most-played') {
      return played.sort((a, b) => (
        b.playCount - a.playCount || b.lastPlayed - a.lastPlayed || compareKeys(a, b)
      ));
    }
    if (mode === 'forgotten') {
      const cutoff = Number.isSafeInteger(now) ? now - FORGOTTEN_THRESHOLD_MS : -1;
      return played
        .filter((record) => record.lastPlayed < cutoff)
        .sort((a, b) => a.lastPlayed - b.lastPlayed || compareKeys(a, b));
    }
    if (mode === 'recent') {
      return played.sort((a, b) => b.lastPlayed - a.lastPlayed || compareKeys(a, b));
    }
    return [];
  }

  function deriveNeverPlayed(candidates, records) {
    const playedKeys = new Set((Array.isArray(records) ? records : [])
      .filter(validHistory)
      .map(recordKey));
    return (Array.isArray(candidates) ? candidates : []).filter((candidate) => {
      const key = recordKey(candidate);
      return !!key && !playedKeys.has(key);
    });
  }

  return Object.freeze({
    FORGOTTEN_DAYS,
    FORGOTTEN_THRESHOLD_MS,
    deriveRecordedGames,
    deriveNeverPlayed,
  });
}));
