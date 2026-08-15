(function exposeLibraryDiagnostics(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyLibraryDiagnostics = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createLibraryDiagnosticsApi() {
  'use strict';

  const MEDIA_FIELDS = Object.freeze(['image', 'thumbnail', 'marquee', 'video']);

  function safeCount(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }

  function compareSystem(a, b) {
    return String(a.id || '').localeCompare(String(b.id || ''));
  }

  function emptyMediaSummary() {
    return {
      gamesWithoutArtwork: 0,
      gamesWithoutVideo: 0,
      missingReferences: { image: 0, thumbnail: 0, marquee: 0, video: 0 },
    };
  }

  function deriveReport(systemResults, biosResults) {
    const systems = Array.isArray(systemResults) ? systemResults.filter(Boolean) : [];
    const biosChecks = Array.isArray(biosResults) ? biosResults.filter(Boolean) : [];
    const successful = systems.filter((system) => system.status === 'ok');
    const errors = systems.filter((system) => system.status === 'error').sort(compareSystem);
    const unsupported = systems.filter((system) => !system.core).sort(compareSystem);
    const missingRomSystems = systems
      .filter((system) => safeCount(system.missingRoms) > 0)
      .sort(compareSystem)
      .map((system) => ({
        id: system.id,
        label: system.label || system.id,
        count: safeCount(system.missingRoms),
      }));

    const media = emptyMediaSummary();
    for (const system of successful) {
      media.gamesWithoutArtwork += safeCount(system.media?.gamesWithoutArtwork);
      media.gamesWithoutVideo += safeCount(system.media?.gamesWithoutVideo);
      for (const field of MEDIA_FIELDS) {
        media.missingReferences[field] += safeCount(system.media?.missingReferences?.[field]);
      }
    }

    const normalizedBios = biosChecks.map((entry) => ({
      id: entry.id,
      label: entry.label || entry.id,
      required: entry.required === true,
      status: ['present', 'missing', 'error'].includes(entry.status) ? entry.status : 'error',
    })).sort(compareSystem);

    return {
      systems: {
        detected: systems.length,
        playable: successful.filter((system) => system.core && safeCount(system.gamesCount) > 0).length,
        empty: successful.filter((system) => safeCount(system.gamesCount) === 0).length,
        errors: errors.length,
        errorSystems: errors.map((system) => ({
          id: system.id,
          label: system.label || system.id,
          message: system.error || 'Library data unavailable',
        })),
      },
      roms: {
        playableGames: successful
          .filter((system) => !!system.core)
          .reduce((total, system) => total + safeCount(system.gamesCount), 0),
        ignoredFiles: systems.reduce((total, system) => total + safeCount(system.ignoredFiles), 0),
        unsupportedFiles: systems.reduce((total, system) => total + safeCount(system.unsupportedFiles), 0),
      },
      missingRoms: {
        total: missingRomSystems.reduce((total, system) => total + system.count, 0),
        systems: missingRomSystems,
      },
      media,
      bios: {
        mapped: normalizedBios.length,
        required: normalizedBios.filter((entry) => entry.required).length,
        optional: normalizedBios.filter((entry) => !entry.required).length,
        present: normalizedBios.filter((entry) => entry.status === 'present').length,
        missing: normalizedBios.filter((entry) => entry.status === 'missing').length,
        failed: normalizedBios.filter((entry) => entry.status === 'error').length,
        systems: normalizedBios,
      },
      unsupported: unsupported.map((system) => ({
        id: system.id,
        label: system.label || system.id,
        reason: 'No compatible EmulatorJS core mapping',
      })),
    };
  }

  return Object.freeze({ MEDIA_FIELDS, deriveReport });
}));
