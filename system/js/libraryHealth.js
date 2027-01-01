// LIBRARY HEALTH: a read-only report on the library, built on demand when the
// LIBRARY HEALTH section of the settings screen opens (settingsScreen.js
// shows it and owns its async generation). It checks gamelists, scanned
// folders, media, BIOS files, EmulatorJS runtimes and the settings file;
// the games are recognised by the server (gameFacts.js). It changes nothing.

function emptyDiagnosticMedia() {
  return {
    gamesWithoutArtwork: 0,
    gamesWithoutVideo: 0,
    missingReferences: { image: 0, thumbnail: 0, marquee: 0, video: 0 },
  };
}

async function analyzeDiagnosticMedia(games, pathsAreKnownPresent = false) {
  const media = emptyDiagnosticMedia();
  const fields = LobbyLibraryDiagnostics.MEDIA_FIELDS;
  const paths = games.flatMap((game) => fields.map((field) => game[field]).filter(Boolean));
  const exists = pathsAreKnownPresent ? null : await checkExistingPaths(paths);
  const isPresent = (path) => !!path && (pathsAreKnownPresent || exists[path] === true);

  for (const game of games) {
    const artworkPresent = ['image', 'thumbnail', 'marquee'].some((field) => isPresent(game[field]));
    if (!artworkPresent) media.gamesWithoutArtwork++;
    if (!isPresent(game.video)) media.gamesWithoutVideo++;
    if (!pathsAreKnownPresent) {
      for (const field of fields) {
        if (game[field] && exists[game[field]] !== true) media.missingReferences[field]++;
      }
    }
  }
  return media;
}

async function analyzeGamelistSystem(system, info) {
  const systemUrlBase = systemFolderUrl(system);
  const response = await fetch(`${systemUrlBase}/gamelist.xml`);
  if (!response.ok) throw createLoadError('gamelist-http', `HTTP ${response.status}`);
  const parsed = parseGamelist(await response.text(), systemUrlBase);
  const romExists = await checkExistingPaths(parsed.map((game) => game.romPath));
  const currentGames = parsed.filter((game) => game.romPath && romExists[game.romPath] === true);
  return {
    id: system.id,
    label: info.label,
    core: info.core,
    status: 'ok',
    gamesCount: currentGames.length,
    ignoredFiles: 0,
    unsupportedFiles: 0,
    missingRoms: parsed.length - currentGames.length,
    media: await analyzeDiagnosticMedia(currentGames),
  };
}

async function analyzeScannedSystem(system, info) {
  const cached = state.cache[system.id];
  let entry = cached ? await Promise.resolve(cached) : null;
  if (!entry || entry.error || !entry.scanDiagnostics) {
    const scan = await requestSystemScan(system.id);
    entry = { games: scan.games, source: 'scan', error: null, scanDiagnostics: scan.diagnostics };
    if (state.systems.some((candidate) => candidate.id === system.id)) state.cache[system.id] = entry;
  }
  return {
    id: system.id,
    label: info.label,
    core: info.core,
    status: 'ok',
    gamesCount: entry.games.length,
    ignoredFiles: entry.scanDiagnostics.ignoredFiles,
    unsupportedFiles: entry.scanDiagnostics.unsupportedFiles,
    unreadableFolders: entry.scanDiagnostics.unreadableFolders,
    missingRoms: 0,
    media: await analyzeDiagnosticMedia(entry.games, true),
  };
}

async function analyzeDiagnosticSystem(system) {
  const info = getSystemInfo(system.id);
  try {
    return system.hasGamelist
      ? await analyzeGamelistSystem(system, info)
      : await analyzeScannedSystem(system, info);
  } catch (error) {
    return {
      id: system.id,
      label: info.label,
      core: info.core,
      status: 'error',
      gamesCount: 0,
      error: system.hasGamelist
        ? 'GAMELIST UNAVAILABLE OR MALFORMED'
        : 'FOLDER SCAN UNAVAILABLE',
      media: emptyDiagnosticMedia(),
    };
  }
}

// How many games have a genre and how many files were recognised
// (gameFacts.js), over the systems that can be played.
async function analyzeDiagnosticGenres() {
  const games = await playableLibraryGames();
  await recognizeSystemsOf(games);
  const systems = new Map();
  for (const game of games) {
    if (!systems.has(game.systemId)) systems.set(game.systemId, { label: getSystemInfo(game.systemId).label, games: 0, withGenre: 0 });
    const system = systems.get(game.systemId);
    system.games++;
    if (gameGenre(game)) system.withGenre++;
  }
  const entries = [...systems.keys()].map((id) => state.cache[id]);
  const sum = (key) => entries.reduce((total, entry) => total + (entry?.files?.[key] || 0), 0);
  return {
    games: games.length,
    withGenre: games.filter((game) => gameGenre(game)).length,
    withData: sum('withData'),
    recognized: games.filter((game) => game.facts?.recognized).length,
    notDownloaded: sum('notDownloaded'),
    failed: entries.some((entry) => entry?.recognition !== 'done'),
    // Where a gamelist would help most.
    lacking: [...systems.values()].filter((system) => system.withGenre * 2 < system.games)
      .sort((a, b) => (b.games - b.withGenre) - (a.games - a.withGenre)),
  };
}

function appendGenreDiagnostics(root, genres) {
  if (genres.games === 0) return;
  appendDiagnosticSection(root, 'GENRES', [
    `${genres.withGenre} OF ${countOf(genres.games, 'GAME')} HAVE A GENRE`,
    ...(genres.withData ? [`${genres.recognized} OF ${countOf(genres.withData, 'CONSOLE GAME')} RECOGNISED BY THEIR FILE`] : []),
    ...(genres.failed ? [toned('SOME GAMES COULD NOT BE CHECKED — CHECK THE SERVER.', 'error')] : []),
  ], [
    ...genres.lacking.map((system) => `${system.label}: ${system.games - system.withGenre} OF ${system.games} WITHOUT A GENRE`),
    ...(genres.notDownloaded ? [toned(`${countOf(genres.notDownloaded, 'FILE')} NOT DOWNLOADED FROM THE CLOUD: KNOWN BY NAME ONLY`, 'hint')] : []),
  ]);
}

// How many games have cheats, from the CHEATS FOLDER and the installed ones
// (POST /api/cheats/count); null when the server cannot say.
async function analyzeDiagnosticCheats() {
  const total = { available: false, folderMissing: false, games: 0, withCheats: 0, withVersions: 0 };
  try {
    const paths = (await playableLibraryGames()).map((game) => game.romPath).filter((path) => path && !isDemoRomPath(path));
    for (let i = 0; i < paths.length; i += RECOGNIZE_CHUNK) {
      const response = await fetch('/api/cheats/count', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: paths.slice(i, i + RECOGNIZE_CHUNK) }),
      });
      const part = await readJsonResponse(response, 'Cheats count');
      for (const key of ['available', 'folderMissing']) total[key] ||= part[key] === true;
      for (const key of ['games', 'withCheats', 'withVersions']) total[key] += part[key];
    }
    return total;
  } catch (error) {
    console.error('The games with cheats could not be counted:', error);
    return null;
  }
}

function appendCheatDiagnostics(root, cheats) {
  if (!cheats) {
    appendDiagnosticSection(root, 'CHEATS', [toned('THE CHEATS COULD NOT BE CHECKED — CHECK THE SERVER.', 'error')]);
    return;
  }
  if (cheats.games === 0) return; // no system that takes cheats
  const missing = cheats.folderMissing ? [toned('THE CHEATS FOLDER CANNOT BE READ: SEE SETTINGS → CHEATS', 'warn')] : [];
  if (!cheats.available) {
    appendDiagnosticSection(root, 'CHEATS', ['NO CHEATS YET'], missing.length ? missing : [toned('SETTINGS → CHEATS INSTALLS THEM OR USES A FOLDER YOU HAVE', 'hint')]);
    return;
  }
  appendDiagnosticSection(root, 'CHEATS', [
    `${cheats.withCheats} OF ${countOf(cheats.games, 'GAME')} ${cheats.games === 1 ? 'HAS' : 'HAVE'} CHEATS`,
    ...(cheats.withVersions ? [`${cheats.withVersions} MORE WHEN YOU CHOOSE A VERSION IN THE PAUSE MENU`] : []),
  ], missing);
}

// The server's BIOS report (/api/bios); null when it cannot be read.
async function analyzeDiagnosticBios() {
  try {
    return await readJsonResponse(await fetch('/api/bios'), 'BIOS check');
  } catch (error) {
    console.error('BIOS check failed:', error);
    return null;
  }
}

const BIOS_STATUS_TEXT = Object.freeze({
  missing: 'MISSING',
  unreadable: 'UNREADABLE',
  incomplete: 'INCOMPLETE',
  partial: 'PARTIAL',
  'unknown-version': 'UNKNOWN VERSION',
  present: 'OK',
});
const BIOS_MEMBER_TEXT = Object.freeze({
  ok: 'OK', 'unknown-version': 'UNKNOWN VERSION', unchecked: 'PRESENT (NO CHECKSUM)', missing: 'MISSING', unreadable: 'UNREADABLE',
});

function biosLibraryLine(entry) {
  const status = entry.status === 'missing'
    ? `${entry.required ? 'REQUIRED' : 'OPTIONAL'} BIOS MISSING`
    : `${BIOS_STATUS_TEXT[entry.status]}${entry.required || entry.status === 'present' ? '' : ' (OPTIONAL)'}`;
  return `${entry.label} · ${entry.file}: ${status}${entry.notes.length ? ` — ${entry.notes.join('; ')}` : ''}`;
}

// A required BIOS that is missing stops the game; anything else short of OK
// is worth a look.
function biosTone(entry) {
  if (entry.status === 'present') return 'ok';
  if (entry.status === 'missing') return entry.required ? 'error' : 'hint';
  return 'warn';
}

// "Your library" is always shown; "all systems" is one line that expands
// (click, Enter or A while the LIBRARY HEALTH section is open).
function appendBiosDiagnostics(root, bios) {
  if (bios.error) {
    appendDiagnosticSection(root, 'BIOS', [toned('THE BIOS CHECK FAILED — CHECK THE SERVER.', 'error')]);
    return;
  }
  const headline = bios.library.length === 0
    ? 'NO SYSTEM IN YOUR LIBRARY USES BIOS FILES'
    : bios.needsAttention > 0
      ? `⚠ ${bios.needsAttention} ${bios.needsAttention === 1 ? 'SYSTEM NEEDS' : 'SYSTEMS NEED'} BIOS FILES`
      : 'BIOS FOR YOUR GAMES: NOTHING REQUIRED IS MISSING';
  appendDiagnosticSection(root, 'BIOS · YOUR LIBRARY', [toned(headline, bios.needsAttention > 0 ? 'warn' : 'ok')],
    bios.library.map((entry) => toned(biosLibraryLine(entry), biosTone(entry))));

  const section = document.createElement('section');
  section.className = 'es-diagnostic-section';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'es-diagnostic-toggle';
  toggle.id = 'es-bios-all-toggle';
  toggle.setAttribute('aria-expanded', state.biosAllExpanded ? 'true' : 'false');
  // (The pixel font has no triangle arrows, hence SHOW / HIDE.)
  toggle.textContent = `ALL SYSTEMS: ${bios.filesPresent} OF ${bios.files.length} BIOS FILES PRESENT · ${state.biosAllExpanded ? 'HIDE' : 'SHOW'}`;
  toggle.addEventListener('click', toggleBiosAllSystems);
  section.appendChild(toggle);
  if (state.biosAllExpanded) {
    for (const file of bios.files) {
      const line = document.createElement('p');
      line.className = 'es-diagnostic-line';
      // A present file can still be incomplete for one system (nes.zip without
      // disksys.rom is fine for NES, not for the Disk System).
      const statuses = file.status === 'missing'
        ? `${file.systems.map((system) => system.label).join(', ')}: MISSING`
        : file.systems.map((system) => `${system.label}: ${BIOS_STATUS_TEXT[system.status]}`).join(' · ');
      line.textContent = `${file.file} · ${statuses}${file.caseVariant ? ` (FOUND AS ${file.caseVariant})` : ''}`;
      section.appendChild(line);
      if (file.status === 'missing' || file.kind === 'file') continue;
      for (const member of file.members) {
        const detail = document.createElement('p');
        detail.className = 'es-diagnostic-detail';
        detail.textContent = `${member.name}: ${BIOS_MEMBER_TEXT[member.status]}`;
        section.appendChild(detail);
      }
    }
  }
  root.appendChild(section);

  if (bios.hints.length) appendDiagnosticSection(root, 'BIOS HINTS', [], bios.hints.map((hint) => toned(hint, 'hint')));
}

// The expander of the "all systems" BIOS list.
function toggleBiosAllSystems() {
  state.biosAllExpanded = !state.biosAllExpanded;
  refreshActiveScreen();
  document.getElementById('es-bios-all-toggle')?.focus?.({ preventScroll: true });
}

// "1 GAME", "2 GAMES": count + noun, singular for one.
function countOf(count, singular, plural = `${singular}S`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

// A report line with a status colour (Phase 7.7c): 'ok', 'warn' (worth a
// look), 'error' (something does not work) or 'hint' (what to do). A plain
// string keeps the neutral colour.
function toned(text, tone) {
  return { text, tone };
}

function appendDiagnosticSection(root, heading, lines, details = []) {
  const section = document.createElement('section');
  section.className = 'es-diagnostic-section';
  const title = document.createElement('h3');
  title.className = 'es-diagnostic-heading';
  title.textContent = heading;
  section.appendChild(title);
  const append = (entry, className) => {
    const paragraph = document.createElement('p');
    paragraph.className = typeof entry === 'object' && entry?.tone ? `${className} is-${entry.tone}` : className;
    paragraph.textContent = typeof entry === 'object' && entry ? entry.text : entry;
    section.appendChild(paragraph);
  };
  for (const line of lines) append(line, 'es-diagnostic-line');
  for (const detail of details) append(detail, 'es-diagnostic-detail');
  root.appendChild(section);
}

// Collects the report: every detected system (onProgress(done, total) after
// each), the BIOS check, and fresh settings and runtime information.
async function collectLibraryHealth(onProgress = null) {
  // The chosen folders are asked for fresh (libraryFoldersView.js); when
  // they changed, the library is read again first. A system whose own
  // folder is not there is counted, not read; one found by its name that may
  // not be read (it has a path) is named with the error.
  const folders = await readChosenFolders();
  await noticeChosenFolders(folders);
  const detected = (state.detectedSystems.length ? state.detectedSystems : librarySystems()).slice();
  const systems = detected.filter((system) => !GONE_FOLDER_ERRORS.includes(system.folder) || system.path);
  let completed = 0;
  onProgress?.(0, systems.length);
  const systemResults = await Promise.all(systems.map(async (system) => {
    const result = await analyzeDiagnosticSystem(system);
    onProgress?.(++completed, systems.length);
    return result;
  }));
  const biosReport = await analyzeDiagnosticBios();
  const genres = await analyzeDiagnosticGenres();
  const cheats = await analyzeDiagnosticCheats();
  const lostGames = await loadLostGames();
  // The "all systems" BIOS list names systems that are not in the library;
  // their display names are loaded like the library's own.
  const biosSystemIds = Object.keys(biosReport?.systems || {})
    .flatMap((id) => getSystemInfo(id).aliases || [id]);
  await Promise.all([loadSettings(), loadRuntimeInfo(), loadSystemLabels(biosSystemIds)]);
  const report = LobbyLibraryDiagnostics.deriveReport(systemResults, biosReport, {
    biosKeyFor: (id) => getSystemInfo(id).biosKey || id,
    labelFor: (id) => getSystemInfo(id).label,
  });
  return {
    ...report,
    genres,
    cheats,
    lostGames,
    about: await loadAbout(),
    reservedFolders: state.reservedFolders.slice(),
    folders,
    notConnected: detected.length - systems.length,
  };
}

// The report as a DOM tree.
function renderLibraryHealth(report) {
  const root = document.createElement('div');
  root.className = 'es-diagnostics';
  const notConnected = report.notConnected || 0;
  if ('about' in report) appendAboutDiagnostics(root, report.about);
  appendDiagnosticSection(root, 'SYSTEMS', [
    `${report.systems.detected + notConnected} DETECTED`,
    toned(`${report.systems.playable} PLAYABLE · ${report.systems.empty} EMPTY · ${report.systems.errors} UNAVAILABLE${notConnected ? ` · ${notConnected} NOT CONNECTED` : ''}`, report.systems.errors || notConnected ? 'warn' : 'ok'),
  ], [
    ...report.systems.errorSystems.map((system) => toned(`${system.label}: ${system.message}`, 'error')),
    // auto-… and custom-… belong to the collection cards.
    ...(report.reservedFolders || []).map((id) => toned(`games/roms/${id}: NOT SHOWN — THE NAME IS RESERVED FOR COLLECTIONS, RENAME THE FOLDER`, 'warn')),
  ]);
  if ('folders' in report) appendLibraryFolderDiagnostics(root, report.folders);
  appendDiagnosticSection(root, 'ROM CHECK', [
    countOf(report.roms.playableGames, 'PLAYABLE GAME'),
    `${countOf(report.roms.ignoredFiles, 'IGNORED FILE')} · ${countOf(report.roms.unsupportedFiles, 'UNSUPPORTED FILE')}`,
  ], report.roms.unreadableFolders.map((system) => (
    toned(`${system.label}: ${countOf(system.count, 'FOLDER')} IN IT MAY NOT BE READ, ITS GAMES ARE NOT LISTED`, 'warn'))));
  appendDiagnosticSection(root, 'MISSING ROMS', [
    report.missingRoms.total === 0
      ? toned('NO BROKEN GAMELIST ROM REFERENCES', 'ok')
      : toned(countOf(report.missingRoms.total, 'MISSING GAMELIST ENTRY', 'MISSING GAMELIST ENTRIES'), 'warn'),
  ], report.missingRoms.systems.map((system) => toned(`${system.label}: ${system.count} MISSING`, 'warn')));
  if ('lostGames' in report) appendLostGamesDiagnostics(root, report.lostGames);
  const brokenMediaRefs = Object.values(report.media.missingReferences).reduce((sum, value) => sum + value, 0);
  appendDiagnosticSection(root, 'MEDIA', [
    `${countOf(report.media.gamesWithoutArtwork, 'GAME')} WITHOUT PREVIEW ART`,
    toned(`${countOf(report.media.gamesWithoutVideo, 'GAME')} WITHOUT VIDEO · ${countOf(brokenMediaRefs, 'BROKEN MEDIA REFERENCE')}`, brokenMediaRefs ? 'warn' : null),
  ], brokenMediaRefs === 0 ? [] : [
    toned(`IMAGE ${report.media.missingReferences.image} · THUMBNAIL ${report.media.missingReferences.thumbnail}`, 'warn'),
    toned(`MARQUEE ${report.media.missingReferences.marquee} · VIDEO ${report.media.missingReferences.video}`, 'warn'),
  ]);
  if (report.genres) appendGenreDiagnostics(root, report.genres);
  if ('cheats' in report) appendCheatDiagnostics(root, report.cheats);
  appendDemoDiagnostics(root);
  appendBiosDiagnostics(root, report.bios);
  appendDiagnosticSection(root, 'UNSUPPORTED', [
    report.unsupported.length === 0
      ? toned('ALL DETECTED SYSTEMS HAVE A CORE MAPPING', 'ok')
      : toned(`${countOf(report.unsupported.length, 'SYSTEM')} CANNOT LAUNCH`, 'warn'),
  ], report.unsupported.map((system) => toned(`${system.label}: ${system.reason}`, 'warn')));
  appendRuntimeDiagnostics(root);
  appendSettingsDiagnostics(root);
  return root;
}
