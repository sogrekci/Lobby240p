// Discovery views: RECENT, FAVORITES, MOST PLAYED, NEVER PLAYED, FORGOTTEN,
// LIBRARY HEALTH and SURPRISE. They temporarily own the sidebar through
// state.discoveryMode and use systemGeneration as their async authority.

function setDiscoveryModeActive(mode) {
  state.discoveryMode = DISCOVERY_MODES[mode] ? mode : null;
  state.discoveryEntries = [];
  state.activeDiscoveryIndex = -1;
  el.sidebarList.removeAttribute('aria-activedescendant');
  for (const [buttonMode, button] of Object.entries(discoveryButtons)) {
    const active = state.discoveryMode === buttonMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.textContent = active ? 'BACK' : DISCOVERY_MODES[buttonMode].label;
  }
}

function showDiscoveryEmpty(mode, message) {
  if (state.discoveryMode !== mode) return;
  state.discoveryEntries = [];
  state.activeDiscoveryIndex = -1;
  el.sidebarTitle.textContent = DISCOVERY_MODES[mode].label;
  el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${escapeHtml(message)}</p>`;
  el.sidebarList.removeAttribute('aria-activedescendant');
  setFavoriteButtonState(false, true);
}

function updateDiscoveryFavoriteButton() {
  if (state.discoveryMode !== 'favorites') {
    setFavoriteButtonState(false, true);
    return;
  }
  const entry = state.discoveryEntries[state.activeDiscoveryIndex];
  setFavoriteButtonState(!!entry, !entry);
}

function renderDiscoveryEntries(mode, entries, generation) {
  if (state.discoveryMode !== mode || generation !== state.systemGeneration) return;
  if (entries.length === 0) {
    showDiscoveryEmpty(mode, 'NO CURRENT GAMES MATCH THIS VIEW.');
    return;
  }

  el.sidebarTitle.textContent = `${DISCOVERY_MODES[mode].label} · ${entries.length}`;
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES[mode].ariaLabel);
  el.sidebarList.innerHTML = '';
  state.discoveryEntries = entries;
  state.activeDiscoveryIndex = 0;
  entries.forEach(({ record, game, info }, index) => {
    el.sidebarList.appendChild(createGameRow(
      `${game.name} · ${info.label}`,
      index,
      'discovery',
      () => {
        state.activeDiscoveryIndex = index;
        setActiveListRow(index);
        updateDiscoveryFavoriteButton();
        navigateToDiscoveryGame(record);
      },
    ));
  });
  setActiveListRow(0);
  updateDiscoveryFavoriteButton();
}

function libraryRecords() {
  try {
    return Object.values(LobbyLibraryState.load()?.games || {});
  } catch (error) {
    return [];
  }
}

async function resolveRecordedDiscovery(records) {
  return (await Promise.all(records.map(async (record) => {
    const systemIndex = state.systems.findIndex((system) => system.id === record.systemId);
    if (systemIndex < 0) return null;
    const info = getSystemInfo(record.systemId);
    if (!info.core) return null;
    try {
      const entry = await loadSystemGames(record.systemId);
      if (entry.error) return null;
      const game = entry.games.find((candidate) => candidate.romPath === record.romPath);
      return game ? { record, game, info } : null;
    } catch (error) {
      return null;
    }
  }))).filter(Boolean);
}

async function resolveNeverPlayedDiscovery(records) {
  const supported = state.systems
    .map((system) => ({ system, info: getSystemInfo(system.id) }))
    .filter(({ info }) => !!info.core);
  const loaded = await Promise.all(supported.map(async ({ system, info }) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return [];
      return entry.games
        .filter((game) => game && typeof game.romPath === 'string' && game.romPath.length > 0)
        .map((game) => ({ systemId: system.id, romPath: game.romPath, game, info }));
    } catch (error) {
      return [];
    }
  }));
  return LobbyLibraryDiscovery.deriveNeverPlayed(loaded.flat(), records)
    .map((candidate) => ({
      record: { systemId: candidate.systemId, romPath: candidate.romPath },
      game: candidate.game,
      info: candidate.info,
    }));
}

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
  const systemUrlBase = `/games/roms/${system.id}`;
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

// "Your library" is always shown; "all systems" is one line that expands
// (click, Enter or A while LIBRARY HEALTH is open).
function appendBiosDiagnostics(root, bios) {
  if (bios.error) {
    appendDiagnosticSection(root, 'BIOS', ['THE BIOS CHECK FAILED — CHECK THE SERVER.']);
    return;
  }
  const headline = bios.library.length === 0
    ? 'NO SYSTEM IN YOUR LIBRARY USES BIOS FILES'
    : bios.needsAttention > 0
      ? `⚠ ${bios.needsAttention} ${bios.needsAttention === 1 ? 'SYSTEM NEEDS' : 'SYSTEMS NEED'} BIOS FILES`
      : 'BIOS FOR YOUR GAMES: NOTHING REQUIRED IS MISSING';
  appendDiagnosticSection(root, 'BIOS · YOUR LIBRARY', [headline], bios.library.map(biosLibraryLine));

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

  if (bios.hints.length) appendDiagnosticSection(root, 'BIOS HINTS', [], bios.hints);
}

function toggleBiosAllSystems() {
  if (state.discoveryMode !== 'diagnostics' || !state.diagnosticsReport) return;
  state.biosAllExpanded = !state.biosAllExpanded;
  const scroll = el.sidebarList.scrollTop;
  renderDiagnosticsReport(state.diagnosticsReport, state.systemGeneration);
  el.sidebarList.scrollTop = scroll;
  document.getElementById('es-bios-all-toggle')?.focus?.({ preventScroll: true });
}

// Up/Down (keys, D-pad) scroll the report.
function scrollDiagnostics(delta) {
  el.sidebarList.scrollBy?.({ top: delta * 80, behavior: 'smooth' });
}

// "1 GAME", "2 GAMES": count + noun, singular for one.
function countOf(count, singular, plural = `${singular}S`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function appendDiagnosticSection(root, heading, lines, details = []) {
  const section = document.createElement('section');
  section.className = 'es-diagnostic-section';
  const title = document.createElement('h3');
  title.className = 'es-diagnostic-heading';
  title.textContent = heading;
  section.appendChild(title);
  for (const line of lines) {
    const paragraph = document.createElement('p');
    paragraph.className = 'es-diagnostic-line';
    paragraph.textContent = line;
    section.appendChild(paragraph);
  }
  for (const detailText of details) {
    const detail = document.createElement('p');
    detail.className = 'es-diagnostic-detail';
    detail.textContent = detailText;
    section.appendChild(detail);
  }
  root.appendChild(section);
}

function renderDiagnosticsReport(report, generation) {
  if (state.discoveryMode !== 'diagnostics' || generation !== state.systemGeneration) return;
  state.diagnosticsReport = report;
  const root = document.createElement('div');
  root.className = 'es-diagnostics';
  appendDiagnosticSection(root, 'SYSTEMS', [
    `${report.systems.detected} DETECTED`,
    `${report.systems.playable} PLAYABLE · ${report.systems.empty} EMPTY · ${report.systems.errors} UNAVAILABLE`,
  ], report.systems.errorSystems.map((system) => `${system.label}: ${system.message}`));
  appendDiagnosticSection(root, 'ROM CHECK', [
    countOf(report.roms.playableGames, 'PLAYABLE GAME'),
    `${countOf(report.roms.ignoredFiles, 'IGNORED FILE')} · ${countOf(report.roms.unsupportedFiles, 'UNSUPPORTED FILE')}`,
  ]);
  appendDiagnosticSection(root, 'MISSING ROMS', [
    report.missingRoms.total === 0 ? 'NO BROKEN GAMELIST ROM REFERENCES' : countOf(report.missingRoms.total, 'MISSING GAMELIST ENTRY', 'MISSING GAMELIST ENTRIES'),
  ], report.missingRoms.systems.map((system) => `${system.label}: ${system.count} MISSING`));
  const brokenMediaRefs = Object.values(report.media.missingReferences).reduce((sum, value) => sum + value, 0);
  appendDiagnosticSection(root, 'MEDIA', [
    `${countOf(report.media.gamesWithoutArtwork, 'GAME')} WITHOUT PREVIEW ART`,
    `${countOf(report.media.gamesWithoutVideo, 'GAME')} WITHOUT VIDEO · ${countOf(brokenMediaRefs, 'BROKEN MEDIA REFERENCE')}`,
  ], brokenMediaRefs === 0 ? [] : [
    `IMAGE ${report.media.missingReferences.image} · THUMBNAIL ${report.media.missingReferences.thumbnail}`,
    `MARQUEE ${report.media.missingReferences.marquee} · VIDEO ${report.media.missingReferences.video}`,
  ]);
  appendBiosDiagnostics(root, report.bios);
  appendDiagnosticSection(root, 'UNSUPPORTED', [
    report.unsupported.length === 0 ? 'ALL DETECTED SYSTEMS HAVE A CORE MAPPING' : `${countOf(report.unsupported.length, 'SYSTEM')} CANNOT LAUNCH`,
  ], report.unsupported.map((system) => `${system.label}: ${system.reason}`));
  appendRuntimeDiagnostics(root);
  appendFrameDiagnostics(root);
  appendSettingsDiagnostics(root);
  el.sidebarTitle.textContent = 'LIBRARY HEALTH';
  el.sidebarList.innerHTML = '';
  el.sidebarList.appendChild(root);
}

async function showLibraryDiagnostics() {
  if (state.discoveryMode === 'diagnostics') {
    exitDiscoveryMode();
    return;
  }
  const systems = (state.detectedSystems.length ? state.detectedSystems : state.systems).slice();
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive('diagnostics');
  hideStatus('system');
  hideStatus('bios');
  hideStatus('discovery');
  state.activeGames = [];
  state.filteredGames = [];
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  el.biosBadge.hidden = true;
  clearGamePanel();
  el.sidebarTitle.textContent = 'LIBRARY HEALTH';
  el.sidebarList.setAttribute('role', 'region');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES.diagnostics.ariaLabel);
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Checking the shelves… 0/' + systems.length + '</p>';

  let completed = 0;
  const systemResults = await Promise.all(systems.map(async (system) => {
    const result = await analyzeDiagnosticSystem(system);
    completed++;
    if (state.discoveryMode === 'diagnostics' && generation === state.systemGeneration) {
      el.sidebarList.innerHTML = `<p class="es-sidebar-hint">Checking the shelves… ${completed}/${systems.length}</p>`;
    }
    return result;
  }));
  const biosReport = await analyzeDiagnosticBios();
  // The "all systems" BIOS list names systems that are not in the library;
  // their display names are loaded like the library's own.
  const biosSystemIds = Object.keys(biosReport?.systems || {})
    .flatMap((id) => getSystemInfo(id).aliases || [id]);
  await Promise.all([loadSettings(), loadRuntimeInfo(), loadFrameInfo().then(loadFrameVerification), loadSystemLabels(biosSystemIds)]);
  if (state.discoveryMode !== 'diagnostics' || generation !== state.systemGeneration) return;
  renderDiagnosticsReport(LobbyLibraryDiagnostics.deriveReport(systemResults, biosReport, {
    biosKeyFor: (id) => getSystemInfo(id).biosKey || id,
    labelFor: (id) => getSystemInfo(id).label,
  }), generation);
}

function exitDiscoveryMode() {
  if (!state.discoveryMode) return;
  if (state.systems.length === 0) {
    ++state.systemGeneration;
    setDiscoveryModeActive(null);
    el.sidebarList.setAttribute('role', 'listbox');
    el.sidebarList.setAttribute('aria-label', 'Games');
    el.sidebarTitle.textContent = '0 GAMES';
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">The ROM shelves are empty.</p>';
    return;
  }
  const currentSystem = state.systems[state.currentIndex];
  const savedSelection = LobbyLibraryState.getSelection();
  renderSystem(state.currentIndex, {
    restoreRomPath: savedSelection?.systemId === currentSystem?.id ? savedSelection.romPath : null,
  });
}

async function showDiscoveryGames(mode) {
  if (!DISCOVERY_MODES[mode] || mode === 'diagnostics' || state.systems.length === 0) return;
  if (state.discoveryMode === mode) {
    exitDiscoveryMode();
    return;
  }

  // A discovery view temporarily owns the sidebar through the existing system
  // generation. System arrows, Surprise, or a newer view invalidate its work.
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive(mode);
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES[mode].ariaLabel);
  hideStatus('system');
  hideStatus('bios');
  hideStatus('discovery');
  state.activeGames = [];
  state.filteredGames = [];
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  el.biosBadge.hidden = true;
  clearGamePanel();

  const records = libraryRecords();
  let selectedRecords = [];
  if (mode === 'recent') {
    selectedRecords = LobbyLibraryDiscovery.deriveRecordedGames('recent', records)
      .slice(0, RECENT_GAME_LIMIT);
  } else if (mode !== 'never-played') {
    selectedRecords = LobbyLibraryDiscovery.deriveRecordedGames(mode, records);
  }

  if (mode !== 'never-played' && selectedRecords.length === 0) {
    const emptyMessages = {
      recent: 'NO PLAYS YET — LAUNCH A GAME FIRST.',
      favorites: 'NO FAVORITES YET — MARK A GAME WITH ☆ FAV.',
      'most-played': 'NO PLAY HISTORY YET — LAUNCH A GAME FIRST.',
      forgotten: `NO FORGOTTEN GAMES — NOTHING IS OLDER THAN ${LobbyLibraryDiscovery.FORGOTTEN_DAYS} DAYS.`,
    };
    showDiscoveryEmpty(mode, emptyMessages[mode]);
    return;
  }

  el.sidebarTitle.textContent = DISCOVERY_MODES[mode].label;
  el.sidebarList.innerHTML = `<p class="es-sidebar-hint">${mode === 'never-played'
    ? 'Checking the whole library…'
    : 'Checking current games…'}</p>`;

  const entries = mode === 'never-played'
    ? await resolveNeverPlayedDiscovery(records)
    : await resolveRecordedDiscovery(selectedRecords);
  if (state.discoveryMode !== mode || generation !== state.systemGeneration) return;
  if (entries.length === 0) {
    const message = mode === 'never-played'
      ? 'NO NEVER-PLAYED GAMES WERE FOUND.'
      : 'NO CURRENT GAMES MATCH THIS VIEW.';
    showDiscoveryEmpty(mode, message);
    return;
  }
  renderDiscoveryEntries(mode, entries, generation);
}

function navigateToDiscoveryGame(record) {
  if (!record || typeof record.systemId !== 'string' || typeof record.romPath !== 'string') return;
  const systemIndex = state.systems.findIndex((system) => system.id === record.systemId);
  if (systemIndex < 0 || !getSystemInfo(record.systemId).core) return;
  renderSystem(systemIndex, { restoreRomPath: record.romPath });
}

function showRecentGames() { return showDiscoveryGames('recent'); }
function navigateToRecentGame(record) { return navigateToDiscoveryGame(record); }
function renderRecentEntries(entries, generation) {
  return renderDiscoveryEntries('recent', entries, generation);
}

for (const [mode, button] of Object.entries(discoveryButtons)) {
  button.addEventListener('click', () => {
    const action = mode === 'diagnostics'
      ? showLibraryDiagnostics()
      : mode === 'settings' ? showSettingsMenu() : showDiscoveryGames(mode);
    action.catch((error) => {
      console.error(`Discovery view failed (${mode}):`, error);
      if (state.discoveryMode === mode) {
        showStatus('LIBRARY DISCOVERY JAMMED — TRY AGAIN.', { scope: 'discovery' });
      }
    });
  });
}

function pickSurpriseCandidate(candidates, currentIdentity = null, random = Math.random) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let pool = candidates;
  if (candidates.length > 1 && currentIdentity) {
    const withoutCurrent = candidates.filter((candidate) => !(
      candidate.systemId === currentIdentity.systemId &&
      candidate.game?.romPath === currentIdentity.romPath
    ));
    if (withoutCurrent.length > 0) pool = withoutCurrent;
  }

  let value = 0;
  try {
    const candidateValue = Number(random());
    if (Number.isFinite(candidateValue)) value = candidateValue;
  } catch (error) {
    value = 0;
  }
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(value * pool.length)));
  return pool[index];
}

async function surpriseMe(random = Math.random) {
  if (state.systems.length === 0) {
    showStatus('NOTHING TO SURPRISE YOU WITH — THE ROM SHELVES ARE EMPTY.', { scope: 'surprise' });
    return null;
  }

  const previousSystem = state.systems[state.currentIndex];
  const previousSelection = state.activeGame?.romPath
    ? { systemId: previousSystem?.id, romPath: state.activeGame.romPath }
    : LobbyLibraryState.getSelection();

  // Surprise is a normal library navigation owner. A system arrow, another
  // Surprise, or discovery navigation increments the same generation and wins.
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive(null);
  hideStatus('system');
  hideStatus('bios');
  hideStatus('surprise');
  state.activeGames = [];
  state.filteredGames = [];
  state.activeLoadSource = null;
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  el.biosBadge.hidden = true;
  el.sidebarTitle.textContent = 'SURPRISE';
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Shuffling the cartridges…</p>';
  clearGamePanel();

  const supportedSystems = state.systems
    .map((system, systemIndex) => ({ system, systemIndex, info: getSystemInfo(system.id) }))
    .filter(({ info }) => !!info.core);

  const loaded = await Promise.all(supportedSystems.map(async ({ system, systemIndex }) => {
    try {
      const entry = await loadSystemGames(system.id);
      if (entry.error) return [];
      return entry.games
        .filter((game) => game && typeof game.romPath === 'string' && game.romPath.length > 0)
        .map((game) => ({ systemId: system.id, systemIndex, game }));
    } catch (error) {
      return [];
    }
  }));

  if (generation !== state.systemGeneration) return null;
  const candidates = loaded.flat();
  const target = pickSurpriseCandidate(candidates, previousSelection, random);
  if (!target) {
    el.sidebarTitle.textContent = 'NO SURPRISE';
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">No playable games were found.</p>';
    showStatus('NOTHING PLAYABLE TURNED UP — CHECK THE LIBRARY AND TRY AGAIN.', {
      scope: 'surprise',
    });
    return null;
  }

  hideStatus('surprise');
  renderSystem(target.systemIndex, { restoreRomPath: target.game.romPath });
  return target;
}

el.surpriseBtn.addEventListener('click', () => {
  surpriseMe().catch((error) => {
    console.error('Surprise Me failed:', error);
    showStatus('THE SURPRISE MACHINE JAMMED — TRY AGAIN.', { scope: 'surprise' });
  });
});
