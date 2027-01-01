(function exposeLibraryState(root, factory) {
  'use strict';

  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyLibraryState = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createLibraryStateApi(root) {
  'use strict';

  const STORAGE_KEY = 'lobby240p_library_state';
  const SCHEMA_VERSION = 4;
  // Version 4 (Phase 7.3b) adds monthly totals per played game:
  // months: { "2026-10": [plays, seconds] }, at most MONTHS_KEPT months.
  const MONTHS_KEPT = 24;
  const MONTH_PATTERN = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

  // The local calendar month of a time, "YYYY-MM".
  function monthKey(timestamp) {
    const date = new Date(timestamp);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function normalizeMonths(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    // Valid months first, then the newest MONTHS_KEPT of them.
    const valid = Object.keys(value).filter((key) => {
      const entry = value[key];
      if (!MONTH_PATTERN.test(key) || !Array.isArray(entry) || entry.length !== 2) return false;
      const [plays, seconds] = entry;
      return Number.isSafeInteger(plays) && plays >= 0 && Number.isSafeInteger(seconds) && seconds >= 0 &&
        (plays > 0 || seconds > 0);
    }).sort().slice(-MONTHS_KEPT);
    const months = {};
    for (const key of valid) months[key] = [value[key][0], value[key][1]];
    return valid.length ? months : null;
  }

  // A copy of `months` with plays and seconds added to one month.
  function addToMonth(months, key, plays, seconds) {
    const current = months?.[key] || [0, 0];
    const next = {
      ...(months || {}),
      [key]: [
        Math.min(Number.MAX_SAFE_INTEGER, current[0] + plays),
        Math.min(Number.MAX_SAFE_INTEGER, current[1] + seconds),
      ],
    };
    return normalizeMonths(next);
  }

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
      const months = normalizeMonths(value.months);
      if (months) record.months = months;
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
    if (value.version === 2 || value.version === 3) {
      // Version 3 lacks the monthly totals: they start with the next play.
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
        ![1, 2, 3, SCHEMA_VERSION].includes(value.version)) {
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
        // Per month, the larger plays and seconds.
        const months = { ...(current.months || {}) };
        for (const [key, [plays, seconds]] of Object.entries(other.months || {})) {
          const mine = months[key] || [0, 0];
          months[key] = [Math.max(mine[0], plays), Math.max(mine[1], seconds)];
        }
        const normalizedMonths = normalizeMonths(months);
        if (normalizedMonths) merged.months = normalizedMonths;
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

  // A game's record and the record of the same game under its new name, as
  // one (1.2): plays and times are added up, the later lastPlayed counts, and
  // Favorite is kept when either has it. The selection follows. Returns a new
  // state.
  function joinGames(value, from, to) {
    const state = normalizeStoredState(value) || emptyState();
    const oldKey = createGameKey(from.systemId, from.romPath);
    const newKey = createGameKey(to.systemId, to.romPath);
    if (!oldKey || !newKey || oldKey === newKey) return state;
    const games = { ...state.games };
    const old = games[oldKey];
    if (old) {
      const now = games[newKey] || {};
      const sum = (a, b) => Math.min(Number.MAX_SAFE_INTEGER, (a || 0) + (b || 0));
      const joined = { systemId: to.systemId, romPath: to.romPath };
      if (old.lastPlayed !== undefined || now.lastPlayed !== undefined) {
        joined.lastPlayed = Math.max(old.lastPlayed ?? 0, now.lastPlayed ?? 0);
        joined.playCount = sum(old.playCount, now.playCount);
        joined.playTime = sum(old.playTime, now.playTime);
        joined.months = { ...(now.months || {}) };
        for (const [month, [plays, seconds]] of Object.entries(old.months || {})) {
          const mine = joined.months[month] || [0, 0];
          joined.months[month] = [sum(mine[0], plays), sum(mine[1], seconds)];
        }
      }
      if (old.favorite || now.favorite) joined.favorite = true;
      delete games[oldKey];
      games[newKey] = joined;
    }
    let { selection } = state;
    if (selection?.romPath === from.romPath && (selection.gameSystemId || selection.systemId) === from.systemId) {
      selection = { ...selection, romPath: to.romPath };
      if (selection.gameSystemId) selection.gameSystemId = to.systemId;
      else selection.systemId = to.systemId;
    }
    return normalizeCurrentState({ version: SCHEMA_VERSION, selection, games });
  }

  const addCounts = (a, b) => Math.min(Number.MAX_SAFE_INTEGER, (a || 0) + (b || 0));
  const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

  // What a page changed (1.3): the difference between the state it last had in
  // common with the server (`base`) and its state now, so that several
  // launchers can save side by side. Plays and times are what came on top;
  // null when nothing changed.
  // { selection?, games: [{ systemId, romPath, favorite?, lastPlayed?, plays?,
  //   playTime?, months?, removed? }] }
  function diffStates(base, now) {
    const a = normalizeStoredState(base) || emptyState();
    const b = normalizeStoredState(now) || emptyState();
    const games = [];
    for (const [key, game] of Object.entries(b.games)) {
      const before = a.games[key] || {};
      const change = {};
      if ((before.favorite === true) !== (game.favorite === true)) change.favorite = game.favorite === true;
      const more = (name) => Math.max(0, (game[name] || 0) - (before[name] || 0));
      if (more('playCount')) change.plays = more('playCount');
      if (more('playTime')) change.playTime = more('playTime');
      if (game.lastPlayed !== undefined && (change.plays || game.lastPlayed !== before.lastPlayed)) {
        change.lastPlayed = game.lastPlayed;
      }
      const months = {};
      for (const [month, [plays, seconds]] of Object.entries(game.months || {})) {
        const old = before.months?.[month] || [0, 0];
        const added = [Math.max(0, plays - old[0]), Math.max(0, seconds - old[1])];
        if (added[0] || added[1]) months[month] = added;
      }
      if (Object.keys(months).length) change.months = months;
      if (Object.keys(change).length) games.push({ systemId: game.systemId, romPath: game.romPath, ...change });
    }
    for (const [key, { systemId, romPath, lastPlayed }] of Object.entries(a.games)) {
      if (b.games[key]) continue;
      // A Favorite that was never played leaves no record; another page may
      // have played it meanwhile, so only the Favorite goes.
      games.push({ systemId, romPath, ...(lastPlayed === undefined ? { favorite: false } : { removed: true }) });
    }
    const changes = { games };
    if (JSON.stringify(a.selection) !== JSON.stringify(b.selection)) changes.selection = b.selection;
    return games.length || 'selection' in changes ? changes : null;
  }

  // `value` with the changes of diffStates in it, as a new state. Whatever is
  // not valid in them is left out.
  function applyChanges(value, changes) {
    const state = normalizeStoredState(value) || emptyState();
    const games = { ...state.games };
    for (const change of Array.isArray(changes?.games) ? changes.games : []) {
      const key = createGameKey(change?.systemId, change?.romPath);
      if (!key) continue;
      if (change.removed === true) {
        delete games[key];
        continue;
      }
      const game = { ...games[key], systemId: change.systemId, romPath: change.romPath };
      if (isCount(change.lastPlayed)) {
        game.lastPlayed = Math.max(game.lastPlayed ?? 0, change.lastPlayed);
        game.playCount = game.playCount || 0;
      }
      // Time alone is no history: the game was removed on another page.
      if (game.lastPlayed !== undefined) {
        if (isCount(change.plays)) game.playCount = addCounts(game.playCount, change.plays);
        if (isCount(change.playTime)) game.playTime = addCounts(game.playTime, change.playTime);
        for (const [month, [plays, seconds]] of Object.entries(normalizeMonths(change.months) || {})) {
          game.months = addToMonth(game.months, month, plays, seconds);
        }
      }
      if (change.favorite === true) game.favorite = true;
      else if (change.favorite === false) delete game.favorite;
      games[key] = game;
    }
    const selection = changes && 'selection' in changes ? changes.selection : state.selection;
    return normalizeCurrentState({ version: SCHEMA_VERSION, selection, games });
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
      const months = addToMonth(previous?.months, monthKey(timestamp), 1, 0);
      if (months) nextRecord.months = months;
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
    // The seconds count toward the month the session ended in.
    function addPlayTime(systemId, romPath, seconds, timestamp = Date.now()) {
      const key = createGameKey(systemId, romPath);
      if (!key || !Number.isSafeInteger(seconds) || seconds <= 0) return false;
      const current = load();
      const previous = current.games[key];
      if (!previous || !Number.isSafeInteger(previous.playCount)) return false;
      const playTime = Math.min(Number.MAX_SAFE_INTEGER, (previous.playTime || 0) + seconds);
      const months = addToMonth(previous.months, monthKey(timestamp), 0, seconds);
      return save({ ...current, games: { ...current.games, [key]: { ...previous, playTime, ...(months ? { months } : {}) } } });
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

    // The keys (createGameKey) of all Favorites, read once: isFavorite reads
    // and checks the whole stored state each time it is asked.
    function getFavoriteKeys() {
      return new Set(Object.entries(load().games)
        .filter(([, record]) => record.favorite === true)
        .map(([key]) => key));
    }

    function getFavoriteGames() {
      return Object.entries(load().games)
        .filter(([, record]) => record.favorite === true)
        .sort(([keyA], [keyB]) => keyA < keyB ? -1 : keyA > keyB ? 1 : 0)
        .map(([, record]) => ({ ...record }));
    }

    return Object.freeze({
      load, save, getSelection, setSelection, recordPlay, addPlayTime, getRecentGames,
      isFavorite, setFavorite, toggleFavorite, getFavoriteGames, getFavoriteKeys,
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
    MONTHS_KEPT,
    monthKey,
    createGameKey,
    normalizeStoredState,
    mergeStates,
    joinGames,
    diffStates,
    applyChanges,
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
    getFavoriteKeys: state.getFavoriteKeys,
  });
}));
