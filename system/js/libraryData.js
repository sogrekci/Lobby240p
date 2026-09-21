// Library data: system list validation, per-system game loading and caching,
// gamelist ROM existence checks and the filesystem-scan fallback. Returns data
// objects; rendering belongs to systemView.js.

function validateSystemsPayload(payload) {
  if (!Array.isArray(payload) || !payload.every((system) => (
    system && typeof system === 'object' &&
    typeof system.id === 'string' && system.id.length > 0 &&
    typeof system.hasGamelist === 'boolean' &&
    typeof system.hasGames === 'boolean'
  ))) {
    throw createLoadError('shape', 'System list has an unexpected shape');
  }
  return payload;
}

function loadSystemGames(systemId) {
  if (state.cache[systemId]) return Promise.resolve(state.cache[systemId]);

  const loadPromise = loadSystemGamesUncached(systemId).then(
    (entry) => {
      if (state.cache[systemId] === loadPromise) state.cache[systemId] = entry;
      return entry;
    },
    (error) => {
      if (state.cache[systemId] === loadPromise) delete state.cache[systemId];
      throw error;
    }
  );
  state.cache[systemId] = loadPromise;
  return loadPromise;
}

async function loadSystemGamesUncached(systemId) {
  const sysMeta = state.systems.find((s) => s.id === systemId);
  if (!sysMeta) {
    return {
      games: [],
      source: 'unknown',
      error: { kind: 'system', message: 'SYSTEM METADATA DISAPPEARED.', canScan: false },
    };
  }

  if (sysMeta.hasGamelist) {
    const systemUrlBase = `/games/roms/${systemId}`;
    let xmlText;
    try {
      const xmlRes = await fetch(`${systemUrlBase}/gamelist.xml`);
      if (!xmlRes.ok) {
        throw createLoadError('gamelist-http', `Gamelist request failed (HTTP ${xmlRes.status})`);
      }
      xmlText = await xmlRes.text();
    } catch (error) {
      return {
        games: [],
        source: 'gamelist',
        error: {
          kind: error.kind || 'gamelist-fetch',
          message: 'GAMELIST COULD NOT BE LOADED — SCAN THE FOLDER INSTEAD?',
          cause: error,
          canScan: true,
        },
      };
    }

    let parsed;
    try {
      parsed = parseGamelist(xmlText, systemUrlBase);
    } catch (error) {
      return {
        games: [],
        source: 'gamelist',
        error: {
          kind: 'gamelist-parse',
          message: 'THIS GAMELIST IS BUSTED — SCAN THE FOLDER INSTEAD?',
          cause: error,
          canScan: true,
        },
      };
    }

    try {
      return { games: await filterToExistingRoms(parsed), source: 'gamelist', error: null };
    } catch (error) {
      return {
        games: [],
        source: 'gamelist',
        error: {
          kind: 'exists',
          message: 'ROM CHECK FAILED — SCAN THE FOLDER INSTEAD?',
          cause: error,
          canScan: true,
        },
      };
    }
  }

  // No gamelist.xml: the server scans the folder and builds a synthetic game
  // list from file names (name = file name, plus matching image/video).
  try {
    const scan = await requestSystemScan(systemId);
    return { games: scan.games, source: 'scan', error: null, scanDiagnostics: scan.diagnostics };
  } catch (error) {
    return {
      games: [],
      source: 'scan',
      error: {
        kind: 'scan',
        message: 'FOLDER SCAN FAILED — CHECK THE ROM FOLDER AND TRY AGAIN.',
        cause: error,
        canScan: false,
      },
    };
  }
}

function normalizeScanDiagnostics(value) {
  const safe = (number) => Number.isSafeInteger(number) && number >= 0 ? number : 0;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ignoredFiles: 0, unsupportedFiles: 0 };
  }
  return {
    ignoredFiles: safe(value.ignoredFiles),
    unsupportedFiles: safe(value.unsupportedFiles),
  };
}

async function requestSystemScan(systemId) {
  const response = await fetch(`/api/scan-folder?system=${encodeURIComponent(systemId)}`);
  const payload = await readJsonResponse(response, 'Folder scan');
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.games) ||
      !payload.games.every((game) => (
        game && typeof game === 'object' &&
        typeof game.name === 'string' &&
        typeof game.romPath === 'string'
      ))) {
    throw createLoadError('shape', 'Folder scan returned an unexpected response');
  }
  return { games: payload.games, diagnostics: normalizeScanDiagnostics(payload.diagnostics) };
}

async function scanSystemFolder(systemId) {
  return (await requestSystemScan(systemId)).games;
}

async function checkExistingPaths(paths) {
  const uniquePaths = [...new Set(paths.filter((path) => typeof path === 'string' && path.length > 0))];
  if (uniquePaths.length === 0) return {};
  const existsMap = {};

  for (let i = 0; i < uniquePaths.length; i += EXISTS_CHUNK) {
    const chunk = uniquePaths.slice(i, i + EXISTS_CHUNK);
    try {
      const res = await fetch('/api/exists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: chunk }),
      });
      const result = await readJsonResponse(res, 'ROM existence check');
      if (!result || typeof result !== 'object' || Array.isArray(result) ||
          !chunk.every((path) => typeof result[path] === 'boolean')) {
        throw createLoadError('shape', 'ROM existence check returned an unexpected response');
      }
      Object.assign(existsMap, result);
    } catch (e) {
      throw createLoadError('exists', 'ROM existence check failed', e);
    }
  }

  return existsMap;
}

async function filterToExistingRoms(games) {
  const withPath = games.filter((g) => !!g.romPath);
  if (withPath.length === 0) return [];
  const existsMap = await checkExistingPaths(withPath.map((g) => g.romPath));

  return withPath.filter((g) => existsMap[g.romPath] === true);
}
