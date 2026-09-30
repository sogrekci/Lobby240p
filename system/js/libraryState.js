(function exposeLibraryState(root, factory) {
  'use strict';

  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyLibraryState = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createLibraryStateApi(root) {
  'use strict';

  const STORAGE_KEY = 'lobby240p_library_state';
  const SCHEMA_VERSION = 3;

  function emptyState() {
    return { version: SCHEMA_VERSION, selection: null, games: {} };
  }

  function normalizeSystemId(value) {
    return typeof value === 'string' && value.length > 0 && !value.includes('\0')
      ? value
      : null;
  }

  function normalizeRomPath(value) {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string' || !value.startsWith('/games/') || value.includes('\0')) {
      return null;
    }

    // Gamelists intentionally retain raw paths such as
    // /games/roms/nes/../../demo/demogame.zip. Validate their logical
    // containment without normalizing the stored identity.
    let depth = 0;
    for (const segment of value.slice('/games/'.length).split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (depth === 0) return null;
        depth--;
      } else {
        depth++;
      }
    }
    return depth > 0 ? value : null;
  }

  // systemId is the carousel card; on a collection card (Phase 7.1) the
  // game's own system is kept as gameSystemId. An older version ignores it.
  function normalizeSelection(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const systemId = normalizeSystemId(value.systemId);
    if (!systemId) return null;
    const selection = { systemId, romPath: normalizeRomPath(value.romPath) };
    const gameSystemId = normalizeSystemId(value.gameSystemId);
    if (gameSystemId && selection.romPath) selection.gameSystemId = gameSystemId;
    return selection;
  }

  function createGameKey(systemId, romPath) {
    const selection = normalizeSelection({ systemId, romPath });
    if (!selection?.romPath) return null;
    return JSON.stringify([selection.systemId, selection.romPath]);
  }

  function normalizeGameRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const key = createGameKey(value.systemId, value.romPath);
    if (!key) return null;

    const hasHistory = Number.isSafeInteger(value.lastPlayed) && value.lastPlayed >= 0 &&
      Number.isSafeInteger(value.playCount) && value.playCount >= 0;
    const favorite = value.favorite === true;
    if (!hasHistory && !favorite) return null;

    const record = {
      systemId: value.systemId,
      romPath: value.romPath,
    };
    if (hasHistory) {
      record.lastPlayed = value.lastPlayed;
      record.playCount = value.playCount;
      // Total seconds in the in-page player (optional; popup play is not timed).
      if (Number.isSafeInteger(value.playTime) && value.playTime > 0) record.playTime = value.playTime;
    }
    if (favorite) record.favorite = true;

    return {
      key,
      record,
    };
  }

  function normalizeGames(value) {
    const games = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return games;
    for (const record of Object.values(value)) {
      const normalized = normalizeGameRecord(record);
      if (normalized) games[normalized.key] = normalized.record;
    }
    return games;
  }

  function normalizeCurrentState(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== SCHEMA_VERSION) {
      return emptyState();
    }
    return {
      version: SCHEMA_VERSION,
      selection: normalizeSelection(value.selection),
      games: normalizeGames(value.games),
    };
  }

  function readStoredState(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { state: emptyState(), migrated: false };
    }
    if (value.version === 1) {
      return {
        state: {
          version: SCHEMA_VERSION,
          selection: normalizeSelection(value.selection),
          games: {},
        },
        migrated: true,
      };
    }
    if (value.version === 2) {
      return {
        state: {
          version: SCHEMA_VERSION,
          selection: normalizeSelection(value.selection),
          games: normalizeGames(value.games),
        },
        migrated: true,
      };
    }
    return { state: normalizeCurrentState(value), migrated: false };
  }

  // Parses a stored/imported value of any supported version into the current
  // schema. Returns null when the value is not a library state at all.
  function normalizeStoredState(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        ![1, 2, SCHEMA_VERSION].includes(value.version)) {
      return null;
    }
    return readStoredState(value).state;
  }

  // Merges two library states without losing play history or Favorites:
  // per game the larger playCount, playTime and newer lastPlayed win and
  // Favorite is kept when either side has it. The primary state's selection wins.
  function mergeStates(primary, secondary) {
    const a = normalizeStoredState(primary) || emptyState();
    const b = normalizeStoredState(secondary) || emptyState();
    const games = { ...a.games };
    for (const [key, other] of Object.entries(b.games)) {
      const current = games[key];
      if (!current) {
        games[key] = { ...other };
        continue;
      }
      const merged = { systemId: current.systemId, romPath: current.romPath };
      const playCount = Math.max(current.playCount || 0, other.playCount || 0);
      const lastPlayed = Math.max(current.lastPlayed ?? -1, other.lastPlayed ?? -1);
      if (lastPlayed >= 0) {
        merged.lastPlayed = lastPlayed;
        merged.playCount = playCount;
        const playTime = Math.max(current.playTime || 0, other.playTime || 0);
        if (playTime > 0) merged.playTime = playTime;
      }
      if (current.favorite === true || other.favorite === true) merged.favorite = true;
      games[key] = merged;
    }
    return normalizeCurrentState({
      version: SCHEMA_VERSION,
      selection: a.selection || b.selection,
      games,
    });
  }

  function createLibraryState(storageOverride) {
    function getStorage() {
      if (storageOverride !== undefined) return storageOverride;
      if (defaultStorage !== undefined) return defaultStorage;
      try {
        return root?.localStorage || null;
      } catch (error) {
        return null;
      }
    }

    function load() {
      try {
        const storage = getStorage();
        if (!storage || typeof storage.getItem !== 'function') return emptyState();
        const raw = storage.getItem(STORAGE_KEY);
        if (!raw) return emptyState();
        const result = readStoredState(JSON.parse(raw));
        if (result.migrated && typeof storage.setItem === 'function') {
          try {
            storage.setItem(STORAGE_KEY, JSON.stringify(result.state));
          } catch (error) {
            // Migration write-back is optional; the in-memory v3 state is usable.
          }
        }
        return result.state;
      } catch (error) {
        return emptyState();
      }
    }

    function save(value) {
      const normalized = normalizeCurrentState(value);
      try {
        const storage = getStorage();
        if (!storage || typeof storage.setItem !== 'function') return false;
        storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        return true;
      } catch (error) {
        return false;
      }
    }

    function getSelection() {
      return load().selection;
    }

    function setSelection(systemId, romPath = null, gameSystemId = null) {
      const selection = normalizeSelection({ systemId, romPath, gameSystemId });
      if (!selection) return false;

      const current = load();
      if (
        current.selection?.systemId === selection.systemId &&
        current.selection?.romPath === selection.romPath &&
        current.selection?.gameSystemId === selection.gameSystemId
      ) return true;

      return save({ ...current, selection });
    }

    function recordPlay(systemId, romPath, timestamp = Date.now()) {
      const key = createGameKey(systemId, romPath);
      if (!key || !Number.isSafeInteger(timestamp) || timestamp < 0) return false;

      const current = load();
      const previous = current.games[key];
      const playCount = Math.min(Number.MAX_SAFE_INTEGER, (previous?.playCount || 0) + 1);
      const nextRecord = { systemId, romPath, lastPlayed: timestamp, playCount };
      if (previous?.playTime > 0) nextRecord.playTime = previous.playTime;
      if (previous?.favorite === true) nextRecord.favorite = true;
      return save({
        ...current,
        games: {
          ...current.games,
          [key]: nextRecord,
        },
      });
    }

    // Adds seconds of play to a game that already has play history (the
    // launch recorded it). Games without history are left alone.
    function addPlayTime(systemId, romPath, seconds) {
      const key = createGameKey(systemId, romPath);
      if (!key || !Number.isSafeInteger(seconds) || seconds <= 0) return false;
      const current = load();
      const previous = current.games[key];
      if (!previous || !Number.isSafeInteger(previous.playCount)) return false;
      const playTime = Math.min(Number.MAX_SAFE_INTEGER, (previous.playTime || 0) + seconds);
      return save({ ...current, games: { ...current.games, [key]: { ...previous, playTime } } });
    }

    function getRecentGames(limit) {
      if (!Number.isSafeInteger(limit) || limit <= 0) return [];
      return Object.entries(load().games)
        .filter(([, record]) => record.playCount > 0)
        .sort(([keyA, a], [keyB, b]) => (
          b.lastPlayed - a.lastPlayed || (keyA < keyB ? -1 : keyA > keyB ? 1 : 0)
        ))
        .slice(0, limit)
        .map(([, record]) => ({ ...record }));
    }

    function isFavorite(systemId, romPath) {
      const key = createGameKey(systemId, romPath);
      return key ? load().games[key]?.favorite === true : false;
    }

    function setFavorite(systemId, romPath, favorite) {
      const key = createGameKey(systemId, romPath);
      if (!key || typeof favorite !== 'boolean') return false;

      const current = load();
      const previous = current.games[key];
      if ((previous?.favorite === true) === favorite) return true;

      const games = { ...current.games };
      if (favorite) {
        games[key] = { ...previous, systemId, romPath, favorite: true };
      } else if (previous && Number.isSafeInteger(previous.lastPlayed) &&
          Number.isSafeInteger(previous.playCount)) {
        const retained = { ...previous };
        delete retained.favorite;
        games[key] = retained;
      } else {
        delete games[key];
      }
      return save({ ...current, games });
    }

    function toggleFavorite(systemId, romPath) {
      const key = createGameKey(systemId, romPath);
      if (!key) return null;
      const favorite = load().games[key]?.favorite !== true;
      return setFavorite(systemId, romPath, favorite) ? favorite : null;
    }

    function getFavoriteGames() {
      return Object.entries(load().games)
        .filter(([, record]) => record.favorite === true)
        .sort(([keyA], [keyB]) => keyA < keyB ? -1 : keyA > keyB ? 1 : 0)
        .map(([, record]) => ({ ...record }));
    }

    return Object.freeze({
      load, save, getSelection, setSelection, recordPlay, addPlayTime, getRecentGames,
      isFavorite, setFavorite, toggleFavorite, getFavoriteGames,
    });
  }

  // The default instance uses localStorage unless the launcher installs
  // another synchronous storage (the server-backed one in libraryData.js).
  let defaultStorage;
  function setStorage(storage) {
    defaultStorage = storage;
  }

  const state = createLibraryState();
  return Object.freeze({
    STORAGE_KEY,
    SCHEMA_VERSION,
    createGameKey,
    normalizeStoredState,
    mergeStates,
    setStorage,
    createLibraryState,
    load: state.load,
    save: state.save,
    getSelection: state.getSelection,
    setSelection: state.setSelection,
    recordPlay: state.recordPlay,
    addPlayTime: state.addPlayTime,
    getRecentGames: state.getRecentGames,
    isFavorite: state.isFavorite,
    setFavorite: state.setFavorite,
    toggleFavorite: state.toggleFavorite,
    getFavoriteGames: state.getFavoriteGames,
  });
}));
