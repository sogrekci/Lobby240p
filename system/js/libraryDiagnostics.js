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

  // BIOS statuses from /api/bios (biosCheck.js), worst first.
  const BIOS_STATUSES = Object.freeze(['missing', 'unreadable', 'incomplete', 'partial', 'unknown-version', 'present']);
  const BIOS_BLOCKING = Object.freeze(['missing', 'unreadable', 'incomplete']);

  function biosStatus(value) {
    return BIOS_STATUSES.includes(value) ? value : 'unreadable';
  }

  function stringList(value) {
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  }

  // Two levels (docs/decisions.md, Phase 6): "your library" lists only systems with
  // playable games, problems first (required before optional, worst status
  // first); "all systems" lists every BIOS file once with its members.
  // biosKeyFor maps a folder ID to its BIOS key (ps1 → psx), labelFor names
  // a system.
  function deriveBiosReport(systemResults, biosReport, { biosKeyFor = (id) => id, labelFor = (id) => id } = {}) {
    const systems = Array.isArray(systemResults) ? systemResults.filter(Boolean) : [];
    if (!biosReport || typeof biosReport !== 'object' || !biosReport.systems || !Array.isArray(biosReport.files)) {
      return { error: true, library: [], needsAttention: 0, files: [], filesPresent: 0, hints: [] };
    }
    const library = [];
    for (const system of systems) {
      if (system.status !== 'ok' || !system.core || safeCount(system.gamesCount) === 0) continue;
      const entry = biosReport.systems[biosKeyFor(system.id)];
      if (!entry || typeof entry !== 'object') continue;
      library.push({
        id: system.id,
        label: system.label || system.id,
        file: String(entry.file || ''),
        required: entry.required === true,
        status: biosStatus(entry.status),
        notes: stringList(entry.notes),
      });
    }
    const rank = (entry) => (entry.status === 'present' ? 2 : entry.required ? 0 : 1);
    library.sort((a, b) => rank(a) - rank(b) ||
      BIOS_STATUSES.indexOf(a.status) - BIOS_STATUSES.indexOf(b.status) ||
      String(a.label).localeCompare(String(b.label)));

    const files = biosReport.files.filter((file) => file && typeof file === 'object').map((file) => {
      const members = Array.isArray(file.members) ? file.members.map((member) => ({
        name: String(member?.name || ''),
        status: ['ok', 'unknown-version', 'unchecked', 'missing', 'unreadable'].includes(member?.status) ? member.status : 'unreadable',
      })) : [];
      const status = !file.present ? 'missing'
        : file.unreadable ? 'unreadable'
          : members.some((member) => member.status === 'unknown-version') ? 'unknown-version'
            : 'present';
      return {
        file: String(file.file || ''),
        kind: file.kind === 'file' ? 'file' : 'zip',
        status,
        caseVariant: typeof file.caseVariant === 'string' ? file.caseVariant : null,
        systems: Object.keys(file.systems || {}).map((id) => ({ id, label: labelFor(id), status: biosStatus(file.systems[id]?.status) })),
        members,
      };
    });
    return {
      error: false,
      library,
      needsAttention: library.filter((entry) => entry.required && BIOS_BLOCKING.includes(entry.status)).length,
      files,
      filesPresent: files.filter((file) => file.status !== 'missing').length,
      hints: Array.isArray(biosReport.hints) ? biosReport.hints.map((hint) => String(hint?.message || '')).filter(Boolean) : [],
    };
  }

  function deriveReport(systemResults, biosReport, biosOptions = {}) {
    const systems = Array.isArray(systemResults) ? systemResults.filter(Boolean) : [];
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
        unreadableFolders: systems.filter((system) => safeCount(system.unreadableFolders) > 0)
          .map((system) => ({ id: system.id, label: system.label || system.id, count: safeCount(system.unreadableFolders) })),
      },
      missingRoms: {
        total: missingRomSystems.reduce((total, system) => total + system.count, 0),
        systems: missingRomSystems,
      },
      media,
      bios: deriveBiosReport(systems, biosReport, biosOptions),
      unsupported: unsupported.map((system) => ({
        id: system.id,
        label: system.label || system.id,
        reason: 'No compatible EmulatorJS core mapping',
      })),
    };
  }

  return Object.freeze({ MEDIA_FIELDS, BIOS_STATUSES, deriveReport, deriveBiosReport });
}));
