// EmulatorJS runtime selection. Keeps the client copy of GET /api/runtime and
// decides, per launch, which EmulatorJS version to use and where to load it
// from, following the emulatorjs.version / emulatorjs.source settings:
//   auto    the installed runtime of that version when it has the system's
//           core, else the versioned CDN; the other source is the fallback
//   online  the versioned CDN only
//   offline the installed runtime only (PLAY is blocked when the core is
//           not installed), never a network request
// A version whose EmulatorJS has no core for the system blocks PLAY in every
// mode (e.g. DOS needs 4.2.2 or newer), and so does a core chosen with
// emulatorjs.core that the version does not have (Phase 7.4d).

function applyRuntimeInfo(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.installed) ||
      !Array.isArray(payload.downloadable) || !payload.coreTables || typeof payload.coreTables !== 'object') {
    throw createLoadError('shape', 'Runtime response has an unexpected shape');
  }
  state.runtime = {
    loaded: true,
    reference: payload.reference || LobbyEmulatorJsRuntime.REFERENCE_VERSION,
    downloadable: payload.downloadable.filter((entry) => LobbyEmulatorJsRuntime.isValidVersion(entry?.version)),
    installed: payload.installed.filter((entry) => LobbyEmulatorJsRuntime.isValidVersion(entry?.version)),
    coreTables: payload.coreTables,
    job: payload.job || null,
    releases: cleanReleases(payload.releases),
  };
  if (runtimeJobActive()) scheduleRuntimePoll();
}

// The releases CHECK FOR NEW VERSIONS found ({ checkedAt, versions }).
function cleanReleases(releases) {
  const versions = Array.isArray(releases?.versions)
    ? releases.versions.filter((entry) => LobbyEmulatorJsRuntime.isValidVersion(entry?.version))
      .map((entry) => ({ version: entry.version, publishedAt: typeof entry.publishedAt === 'string' ? entry.publishedAt : null }))
    : [];
  return { checkedAt: typeof releases?.checkedAt === 'string' ? releases.checkedAt : null, versions };
}

function foundRelease(version) {
  return state.runtime.releases.versions.find((entry) => entry.version === version) || null;
}

// Never throws; without runtime information AUTO launches use the CDN and
// OFFLINE launches are blocked (nothing local is known to be verified).
async function loadRuntimeInfo() {
  try {
    applyRuntimeInfo(await readJsonResponse(await fetch('/api/runtime'), 'Runtime request'));
    return true;
  } catch (error) {
    console.warn('Runtime information unavailable.', error);
    // An earlier answer no longer says what is on disk: nothing installed
    // counts as checked until a refresh succeeds.
    state.runtime = { ...state.runtime, loaded: false, installed: [] };
    return false;
  }
}

function installedRuntime(version) {
  return state.runtime.installed.find((entry) => entry.version === version) || null;
}

// The core EmulatorJS will use for this EmulatorJS system id in a version,
// or null when that version is known not to support it. Lobby240p passes
// either a system key (nes, segaMD) or a core name (a5200, mame2003).
// Returns undefined when the version's core table is unknown.
function emulatorCoreFor(version, ejsSystem) {
  const table = state.runtime.coreTables[version];
  if (!table) return undefined;
  if (Array.isArray(table[ejsSystem]) && table[ejsSystem].length > 0) return table[ejsSystem][0];
  return Object.values(table).some((cores) => cores.includes(ejsSystem)) ? ejsSystem : null;
}

// The cores a version offers for an EmulatorJS system id, the default first
// ([] when it has none; undefined when its core table is unknown). A core
// name (a5200, mame2003) comes first in its system's list.
function emulatorCoresFor(version, ejsSystem) {
  const table = state.runtime.coreTables[version];
  if (!table) return undefined;
  if (Array.isArray(table[ejsSystem]) && table[ejsSystem].length > 0) return table[ejsSystem].slice();
  const listed = Object.values(table).find((cores) => cores.includes(ejsSystem));
  return listed ? [ejsSystem, ...listed.filter((core) => core !== ejsSystem)] : [];
}

// What a game (or, without romPath, a system) runs: the EmulatorJS version,
// the core chosen with emulatorjs.core (null for DEFAULT), the core that
// runs (undefined when the version's core table is unknown, null when the
// version has no core for it) and `param`, what the player gets as EJS_core
// (the system id, or the chosen core).
function launchCoreFor(systemId, romPath = null) {
  const ejsSystem = getSystemInfo(systemId).core;
  const version = effectiveSetting('emulatorjs.version', systemId, romPath) || state.runtime.reference || LobbyEmulatorJsRuntime.REFERENCE_VERSION;
  const setting = effectiveSetting('emulatorjs.core', systemId, romPath);
  const chosen = setting && setting !== 'default' ? setting : null;
  const cores = ejsSystem && state.runtime.loaded ? emulatorCoresFor(version, ejsSystem) : undefined;
  let core;
  if (cores === undefined) core = chosen || undefined;
  else if (cores.length === 0) core = null;
  else core = chosen ? (cores.includes(chosen) ? chosen : null) : cores[0];
  return { version, ejsSystem, chosen, cores, core, param: chosen || ejsSystem };
}

// Cores whose threaded build does not run in EmulatorJS 4.2.3: the game
// starts and stops after a few frames (pcsx_rearmed-thread, measured
// 2026-12-04 with a .chd and an .m3u). emulatorjs.threads ON is ignored
// for them (Phase 7.8).
const THREADS_BROKEN_CORES = new Set(['pcsx_rearmed']);

// The core that runs for this system or game when its threaded build is
// broken, else null.
function threadsBrokenCore(systemId, romPath = null) {
  const { core } = launchCoreFor(systemId, romPath);
  return core && THREADS_BROKEN_CORES.has(core) ? core : null;
}

function versionChoices() {
  const versions = new Set([state.runtime.reference || LobbyEmulatorJsRuntime.REFERENCE_VERSION]);
  for (const entry of state.runtime.downloadable) versions.add(entry.version);
  for (const entry of state.runtime.installed) versions.add(entry.version);
  for (const entry of state.runtime.releases.versions) versions.add(entry.version);
  return [...versions].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

// Short status of a version for menus: its install label or NOT INSTALLED.
function versionTag(version) {
  const installed = installedRuntime(version);
  if (installed) return installed.label.toUpperCase();
  return 'NOT INSTALLED';
}

// Decides how to launch a game of `systemId` (folder id) whose EmulatorJS
// system id is `ejsSystem`. `blocked` explains why PLAY must stay disabled.
function resolveLaunchRuntime(systemId, ejsSystem, romPath = null) {
  const launch = launchCoreFor(systemId, romPath);
  const { version, core } = launch;
  const source = effectiveSetting('emulatorjs.source') || 'auto';
  const result = { version, source, runtime: 'cdn', fallback: source === 'auto', blocked: null, core: launch.param };

  if (needsTheComputer(launch)) {
    result.blocked = {
      code: 'needs-computer',
      badge: '⚠ NEEDS THE COMPUTER',
      message: `${String(getSystemInfo(systemId).label).toUpperCase()} GAMES NEED A SECURE CONNECTION, WHICH A DEVICE ON THE HOME NETWORK DOES NOT HAVE. PLAY THEM ON THE COMPUTER.`,
    };
    return result;
  }
  if (core === null && launch.chosen && launch.cores.length > 0) {
    result.blocked = {
      code: 'no-chosen-core',
      badge: `⚠ NO ${launch.chosen.toUpperCase()} IN EMULATORJS ${version}`,
      message: `EMULATORJS ${version} HAS NO ${launch.chosen.toUpperCase()} CORE — ${whereToFix('CHOOSE ANOTHER CORE OR VERSION IN SETTINGS.')}`,
    };
    return result;
  }
  if (core === null) {
    result.blocked = {
      code: 'no-core',
      badge: `⚠ NO CORE IN EMULATORJS ${version}`,
      message: `EMULATORJS ${version} HAS NO CORE FOR THIS SYSTEM — ${whereToFix('CHOOSE ANOTHER VERSION IN SETTINGS.')}`,
    };
    return result;
  }

  const installed = installedRuntime(version);
  const localReady = !!installed && installed.sharedComplete === true &&
    (core === undefined ? installed.label === 'unverified' : installed.cores.includes(core));

  if (source === 'online') return result;
  if (source === 'offline') {
    result.runtime = 'local';
    result.fallback = false;
    // Without the server's inventory nothing is known to be verified, so
    // nothing local runs (code review 2026-12-11).
    if (!state.runtime.loaded) {
      result.blocked = {
        code: 'not-checked',
        badge: '⚠ EMULATORJS NOT CHECKED',
        message: `THE INSTALLED EMULATORJS COULD NOT BE CHECKED — ${whereToFix('RELOAD THE PAGE, SEE LIBRARY HEALTH, OR SWITCH THE SOURCE TO AUTO.')}`,
      };
    } else if (!localReady) {
      result.blocked = {
        code: 'not-installed',
        badge: '⚠ CORE NOT INSTALLED',
        message: `CORE NOT INSTALLED FOR OFFLINE USE — ${whereToFix(`INSTALL EMULATORJS ${version} IN SETTINGS OR SWITCH THE SOURCE TO AUTO.`)}`,
      };
    }
    return result;
  }
  if (localReady) result.runtime = 'local';
  // AUTO falls back to the local files only when they are known to be
  // complete and verified: an install that is partial or changed, or one
  // that could not be checked, is never run.
  else result.fallback = false;
  return result;
}

// Reflects the current system's runtime state on the badge; returns the
// blocking reason for PLAY, if any.
function updateRuntimeBadge(systemId, ejsSystem, romPath = null) {
  const resolution = systemId && ejsSystem ? resolveLaunchRuntime(systemId, ejsSystem, romPath) : null;
  const blocked = resolution?.blocked || null;
  el.runtimeBadge.hidden = !blocked;
  if (blocked) {
    el.runtimeBadge.textContent = `${badgeSystemPrefix(systemId)}${blocked.badge}`;
    el.runtimeBadge.title = isDevicePage() ? blocked.message : `${blocked.message} (opens SETTINGS)`;
  }
  return blocked;
}

el.runtimeBadge.addEventListener('click', () => {
  if (isOwnersPage()) openSettingsScreen({ section: 'emulatorjs' });
});

// ---------- installing runtimes (SETTINGS) ----------

const RUNTIME_POLL_MS = 700;
let runtimePollTimer = null;

function formatMegabytes(bytes) {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function runtimeJobActive() {
  const status = state.runtime.job?.status;
  return status === 'running' || status === 'finishing';
}

// The cores (or EmulatorJS system ids, when the core table is unknown) the
// library runs with `version`: each playable system's, and each game's with
// a version or core of its own (game-level settings lines).
function libraryCoresUsing(version) {
  const wanted = new Set();
  const add = (systemId, romPath) => {
    const launch = launchCoreFor(systemId, romPath);
    if (launch.version !== version || !launch.ejsSystem || isDemoSystem(systemId)) return;
    if (launch.core) wanted.add(launch.core);
    else if (launch.core === undefined) wanted.add(launch.param);
  };
  for (const system of librarySystems()) add(system.id);
  for (const entry of state.settings.entries) {
    if (entry.scope.level !== 'game' || !entry.scope.systemId || !entry.scope.gamePath) continue;
    if (entry.key !== 'emulatorjs.version' && entry.key !== 'emulatorjs.core') continue;
    add(entry.scope.systemId, gameRomPath(entry.scope.systemId, entry.scope.gamePath));
  }
  return [...wanted];
}

// A game's ROM path from its settings path (relative to the system folder,
// or root-relative for a ROM elsewhere; see settingsSchema.gamePathFor).
function gameRomPath(systemId, gamePath) {
  return gamePath.startsWith('/') ? gamePath : `/games/roms/${systemId}/${gamePath}`;
}

// Versions the library uses besides `version` (systems or games set to
// another one).
function otherLibraryVersions(version) {
  const versions = new Set();
  for (const system of librarySystems()) versions.add(launchCoreFor(system.id).version);
  for (const entry of state.settings.entries) {
    if (entry.key === 'emulatorjs.version' && entry.scope.level !== 'global') versions.add(entry.value);
  }
  versions.delete(version);
  return [...versions].filter((entry) => LobbyEmulatorJsRuntime.isValidVersion(entry)).sort();
}

// Bytes still to download for the shared files and these systems' cores.
function remainingInstallBytes(version, ejsSystems) {
  const entry = state.runtime.downloadable.find((candidate) => candidate.version === version);
  if (!entry) return null;
  const installed = installedRuntime(version);
  const sharedDone = installed?.sharedComplete === true && installed.label !== 'unverified';
  let bytes = sharedDone ? 0 : entry.sharedBytes || 0;
  // A core name stands for itself (emulatorCoreFor maps it to itself).
  const cores = ejsSystems === 'all'
    ? Object.keys(entry.coreBytes || {})
    : [...new Set(ejsSystems.map((id) => emulatorCoreFor(version, id)).filter(Boolean))];
  for (const core of cores) {
    if (!installed?.cores?.includes(core)) bytes += entry.coreBytes?.[core] || 0;
  }
  return bytes;
}

// Install rows of the settings screen: the global level installs for the
// library (its version, and a row for each other version the library's
// systems or games use) or every core, the system and game levels for that
// system or game (its version and core).
function runtimeInstallRows(level, context) {
  if (!state.runtime.loaded) return [];
  const romPath = level === 'game' ? context.romPath : null;
  const version = level === 'global'
    ? effectiveSetting('emulatorjs.version') || state.runtime.reference
    : effectiveSetting('emulatorjs.version', context.systemId, romPath) || state.runtime.reference;

  if (runtimeJobActive()) {
    const job = state.runtime.job;
    const percent = job.totalBytes > 0 ? Math.floor((job.doneBytes / job.totalBytes) * 100) : 0;
    return [{
      type: 'action',
      label: `INSTALLING ${job.version}`,
      value: job.status === 'finishing' ? 'FINISHING' : `${percent}%`,
      progress: job.status === 'finishing' ? 1 : percent / 100,
      help: `Downloading and verifying ${job.doneFiles} of ${job.totalFiles} files (${formatMegabytes(job.doneBytes)} of ${formatMegabytes(job.totalBytes)}). ENTER cancels.`,
      run: cancelRuntimeInstall,
    }];
  }

  const manualRow = (target) => {
    if (installedRuntime(target)) {
      const help = `EmulatorJS ${target} is installed, but Lobby240p has no file list (manifest) for this version, so it cannot verify it.`;
      return { type: 'action', label: `INSTALL ${target}`, value: 'UNVERIFIED', help, run: () => showStatus(help.toUpperCase(), { scope: 'settings' }) };
    }
    const help = `Lobby240p cannot download EmulatorJS ${target}. Download that release from github.com/EmulatorJS/EmulatorJS/releases and extract its data/ folder into runtime/emulatorjs/${target}/.`;
    return { type: 'action', label: `INSTALL ${target}`, value: 'MANUAL', help, run: () => showStatus(help.toUpperCase(), { scope: 'settings' }) };
  };
  const downloadable = (target) => state.runtime.downloadable.some((entry) => entry.version === target);
  if (!downloadable(version)) return [manualRow(version)];

  const installRow = (label, systems, scope, help, target = version) => {
    const bytes = remainingInstallBytes(target, systems);
    const upToDate = bytes === 0;
    return {
      type: 'action',
      label,
      version: target,
      systems,
      value: upToDate ? 'INSTALLED' : formatMegabytes(bytes),
      help: upToDate ? `Everything this needs from EmulatorJS ${target} is installed and verified.` : help,
      run: upToDate
        ? () => showStatus(`EMULATORJS ${target} IS ALREADY INSTALLED FOR THIS.`, { scope: 'settings', transient: true })
        : () => startRuntimeInstall(target, scope, scope === 'all' ? [] : systems),
    };
  };

  if (level === 'global') {
    const rows = [
      installRow('INSTALL MY SYSTEMS', libraryCoresUsing(version), 'mine',
        `Download and verify EmulatorJS ${version} with the cores your library uses (the cores chosen for systems and games included), for offline play.`),
      installRow('INSTALL ALL CORES', 'all', 'all',
        `Download and verify EmulatorJS ${version} with every core.`),
    ];
    // Systems or games set to another version get a row of their own.
    for (const other of otherLibraryVersions(version)) {
      rows.push(downloadable(other)
        ? installRow(`INSTALL ${other} FOR MY GAMES`, libraryCoresUsing(other), 'mine',
          `Download and verify EmulatorJS ${other}, which systems or games of your library use, with their cores.`, other)
        : manualRow(other));
    }
    return rows;
  }
  if (!context.systemId || isDemoSystem(context.systemId)) return [];
  const launch = launchCoreFor(context.systemId, romPath);
  if (!launch.ejsSystem) return [];
  const wanted = [launch.core || launch.param];
  if (level === 'game') {
    return [installRow('INSTALL THIS GAME', wanted, 'mine',
      `Download and verify EmulatorJS ${version} with the core this game runs (${String(launch.core || launch.param).toUpperCase()}).`)];
  }
  return [installRow('INSTALL THIS SYSTEM', wanted, 'mine',
    `Download and verify EmulatorJS ${version} with the core this system runs (${String(launch.core || launch.param).toUpperCase()}).`)];
}

// One-line description of a version for the SETTINGS hint.
function versionHint(version) {
  const installed = installedRuntime(version);
  const parts = [`${version}: ${versionTag(version)}`];
  const release = foundRelease(version);
  if (version === state.runtime.reference) parts.push('tested with Lobby240p');
  else if (release && !installed) parts.push(`UNTESTED new release${release.publishedAt ? ` of ${release.publishedAt.slice(0, 10)}` : ''}, plays from the CDN`);
  else parts.push('not tested with Lobby240p');
  if (installed) parts.push(`${formatMegabytes(installed.bytes)} on disk, ${installed.cores.length} cores`);
  else if (!state.runtime.downloadable.some((entry) => entry.version === version)) parts.push('manual install only');
  return parts.join(' · ');
}

// ---------- OFFLINE AND VERIFIED (SETTINGS → EMULATORJS, Phase 4c) ----------

// Which of the library's systems start from an installed, verified runtime
// (the version and core each runs), as LIBRARY HEALTH counts OFFLINE READY.
// status: ready, unverified (starts from an installed version Lobby240p has
// no manifest for), online (emulatorjs.source=online: the CDN, whatever is
// installed), missing (an install would fix it; until then AUTO uses the CDN
// and OFFLINE does not start it), no-core or no-chosen-core (the version has
// no such core: no install fixes it).
function offlineReadiness() {
  const online = effectiveSetting('emulatorjs.source') === 'online';
  const systems = [];
  for (const system of librarySystems()) {
    const info = getSystemInfo(system.id);
    if (!info.core || isDemoSystem(system.id)) continue;
    const launch = launchCoreFor(system.id);
    const { core } = launch;
    const installed = installedRuntime(launch.version);
    let status = 'missing';
    if (core === null) status = launch.chosen ? 'no-chosen-core' : 'no-core';
    else if (online) status = 'online';
    else if (installed?.sharedComplete && (core === undefined || installed.cores.includes(core))) {
      status = installed.label === 'unverified' ? 'unverified' : 'ready';
    }
    systems.push({ id: system.id, info, launch, status });
  }
  const ready = systems.filter((entry) => entry.status === 'ready').length;
  return { ready, counted: systems.length, systems };
}

// The first row of SETTINGS → EMULATORJS at the global level: how much of
// the library plays offline from verified files; ENTER installs the rest.
function offlineSummaryRows(level) {
  if (level !== 'global' || !state.runtime.loaded || runtimeJobActive()) return [];
  const { ready, counted, systems } = offlineReadiness();
  if (counted === 0) return [];
  const noun = counted === 1 ? 'SYSTEM' : 'SYSTEMS';
  const installRows = runtimeInstallRows('global', null);
  const pending = installRows.filter((row) => row.label !== 'INSTALL ALL CORES' && !['INSTALLED', 'UNVERIFIED'].includes(row.value));
  const downloadable = pending.filter((row) => row.value !== 'MANUAL');
  const count = (...statuses) => systems.filter((entry) => statuses.includes(entry.status)).length;
  const source = effectiveSetting('emulatorjs.source');
  const sourceOnline = source === 'online';
  const missing = count('missing');
  const unverified = count('unverified');
  const unfixable = count('no-core', 'no-chosen-core');

  const bytes = downloadable.reduce((sum, row) => sum + (remainingInstallBytes(row.version, row.systems) || 0), 0);
  let help;
  if (sourceOnline) {
    help = 'EmulatorJS source is ONLINE: every game loads EmulatorJS from the internet (the CDN), which Lobby240p cannot verify, whatever is installed. AUTO or OFFLINE uses the installed files.';
    if (downloadable.length) help += ` ENTER downloads and verifies what is missing (${formatMegabytes(bytes)}), like the install rows below.`;
  } else if (ready === counted) {
    help = `${counted === 1 ? 'Your library\'s system starts' : `All ${counted} systems of your library start`} from this computer, from EmulatorJS files Lobby240p verified one by one (SHA-256). No internet connection is needed.`;
    // Games with a core or version of their own may still miss theirs.
    if (downloadable.length) help += ` Games with a core or version of their own still need ${formatMegabytes(bytes)}: ENTER downloads and verifies it.`;
  } else {
    help = `${ready} of ${counted} ${noun.toLowerCase()} ${ready === 1 || counted === 1 ? 'starts' : 'start'} from this computer, from EmulatorJS files Lobby240p verified one by one (SHA-256).`;
    if (missing && source === 'offline') help += ` ${missing} ${missing === 1 ? 'does' : 'do'} not start until ${missing === 1 ? 'its' : 'their'} EmulatorJS files are installed: EmulatorJS source is OFFLINE.`;
    else if (missing) help += ` ${missing} ${missing === 1 ? 'loads' : 'load'} EmulatorJS from the internet (the CDN), which Lobby240p cannot verify, and ${missing === 1 ? 'needs' : 'need'} a connection.`;
    if (unverified) help += ` ${unverified} ${unverified === 1 ? 'starts' : 'start'} from this computer too, but from an EmulatorJS version Lobby240p has no file list for and cannot verify.`;
    if (pending.length) {
      help += downloadable.length
        ? ` ENTER downloads and verifies what is missing (${formatMegabytes(bytes)}), like the install rows below.`
        : ' ENTER explains how to install it by hand.';
    }
    if (unfixable) help += ` ${unfixable} ${unfixable === 1 ? 'system has' : 'systems have'} no core in ${unfixable === 1 ? 'its' : 'their'} EmulatorJS version: see LIBRARY HEALTH.`;
  }
  return [{
    type: 'action',
    label: 'OFFLINE AND VERIFIED',
    value: `${ready} OF ${counted} ${noun}`,
    progress: ready / counted,
    help,
    run: () => {
      if (pending.length) return pending[0].run();
      if (ready === counted) return showStatus('EVERY SYSTEM OF YOUR LIBRARY PLAYS OFFLINE FROM VERIFIED FILES.', { scope: 'settings', transient: true });
      if (sourceOnline) return showStatus('THE SOURCE IS ONLINE — CHOOSE AUTO OR OFFLINE TO PLAY FROM THE INSTALLED FILES.', { scope: 'settings' });
      if (!unfixable) return showStatus(`${unverified} ${unverified === 1 ? 'SYSTEM STARTS' : 'SYSTEMS START'} FROM AN EMULATORJS VERSION LOBBY240P HAS NO FILE LIST FOR AND CANNOT VERIFY.`, { scope: 'settings' });
      return showStatus(`${unfixable} ${unfixable === 1 ? 'SYSTEM HAS' : 'SYSTEMS HAVE'} NO CORE IN ${unfixable === 1 ? 'ITS' : 'THEIR'} EMULATORJS VERSION — SEE LIBRARY HEALTH.`, { scope: 'settings' });
    },
  }];
}

// ---------- CHECK FOR NEW VERSIONS (SETTINGS → EMULATORJS) ----------

let releaseCheckRunning = false;

// The global row: asks GitHub, through the server, for stable EmulatorJS
// releases newer than the reference. Only when chosen: Lobby240p never
// checks in the background.
function releaseCheckRow() {
  const { checkedAt, versions } = state.runtime.releases;
  const reference = state.runtime.reference;
  let value = 'NOT CHECKED';
  if (releaseCheckRunning) value = 'CHECKING…';
  else if (checkedAt && versions.length) value = `${versions.length} NEW`;
  else if (checkedAt) value = 'NONE NEWER';
  let found = '';
  if (checkedAt) {
    found = versions.length
      ? ` Last checked ${checkedAt.slice(0, 10)}: ${versions.map((entry) => entry.version).join(', ')}.`
      : ` Last checked ${checkedAt.slice(0, 10)}: none newer.`;
  }
  return {
    type: 'action',
    label: 'CHECK FOR NEW VERSIONS',
    value,
    help: `Ask GitHub for EmulatorJS releases newer than ${reference}, the version Lobby240p is tested with. Lobby240p goes online for this only when you ask. New versions join the choices of VERSION, untested: they play from the CDN, and their offline install is manual.${found}`,
    run: checkForNewVersions,
  };
}

async function checkForNewVersions() {
  if (releaseCheckRunning) return;
  releaseCheckRunning = true;
  refreshRuntimeViews();
  try {
    const response = await fetch('/api/runtime/releases', { method: 'POST' });
    let payload = null;
    try { payload = await response.json(); } catch (error) { /* reported below */ }
    if (payload?.releases) state.runtime.releases = cleanReleases(payload.releases);
    if (!response.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
    const versions = state.runtime.releases.versions.map((entry) => entry.version);
    showStatus(versions.length
      ? `NEW EMULATORJS ${versions.length === 1 ? 'VERSION' : 'VERSIONS'}: ${versions.join(', ')} — UNTESTED, CHOOSE IN VERSION.`
      : `NO EMULATORJS RELEASE IS NEWER THAN ${state.runtime.reference}.`, { scope: 'settings', transient: true });
  } catch (error) {
    console.warn('Release check failed.', error);
    showStatus(`COULD NOT CHECK FOR NEW VERSIONS — ${String(error.message || 'unknown error').toUpperCase()}.`, { scope: 'settings' });
  } finally {
    releaseCheckRunning = false;
    refreshRuntimeViews();
  }
}

async function startRuntimeInstall(version, scope, systems) {
  try {
    const response = await fetch('/api/runtime/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, scope, systems }),
    });
    const payload = await readJsonResponse(response, 'Runtime install');
    state.runtime.job = payload.job;
    hideStatus('runtime');
    scheduleRuntimePoll();
    refreshRuntimeViews();
  } catch (error) {
    console.error('Runtime install could not start:', error);
    showStatus('THE EMULATORJS INSTALLATION COULD NOT START.', { scope: 'runtime' });
  }
}

async function cancelRuntimeInstall() {
  try {
    const payload = await readJsonResponse(await fetch('/api/runtime/install', { method: 'DELETE' }), 'Runtime cancel');
    state.runtime.job = payload.job;
  } catch (error) {
    console.error('Runtime install could not be cancelled:', error);
  }
  refreshRuntimeViews();
}

function scheduleRuntimePoll() {
  clearTimeout(runtimePollTimer);
  runtimePollTimer = setTimeout(pollRuntimeInstall, RUNTIME_POLL_MS);
}

async function pollRuntimeInstall() {
  try {
    const payload = await readJsonResponse(await fetch('/api/runtime/install'), 'Runtime install status');
    state.runtime.job = payload.job;
  } catch (error) {
    console.warn('Runtime install status unavailable.', error);
  }
  if (runtimeJobActive()) {
    refreshRuntimeViews();
    scheduleRuntimePoll();
    return;
  }
  const job = state.runtime.job;
  await loadRuntimeInfo();
  if (job?.status === 'done') {
    showStatus(`EMULATORJS ${job.version} INSTALLED AND VERIFIED — ${job.cores.length} ${job.cores.length === 1 ? 'CORE' : 'CORES'} READY.`, { scope: 'runtime', transient: true });
  } else if (job?.status === 'failed') {
    showStatus(`THE EMULATORJS ${job.version} INSTALLATION FAILED — ${String(job.error || 'unknown error').toUpperCase()}.`, { scope: 'runtime' });
  } else if (job?.status === 'cancelled') {
    showStatus(`THE EMULATORJS ${job.version} INSTALLATION WAS CANCELLED.`, { scope: 'runtime', transient: true });
  }
  refreshRuntimeViews();
}

function refreshRuntimeViews() {
  refreshActiveScreen();
  updatePlayAvailability();
}

// ---------- Library Health ----------

function appendRuntimeDiagnostics(root) {
  const source = String(effectiveSetting('emulatorjs.source') || 'auto').toUpperCase();
  const version = effectiveSetting('emulatorjs.version') || state.runtime.reference;
  const lines = [`SOURCE ${source} · VERSION ${version} (${versionTag(version)})`];
  const details = [];
  if (!state.runtime.loaded) {
    lines.push(toned('RUNTIME INFORMATION UNAVAILABLE', 'error'));
  } else if (state.runtime.installed.length === 0) {
    lines.push(source === 'OFFLINE'
      ? toned('NO RUNTIME INSTALLED — WITH SOURCE OFFLINE NO GAME STARTS', 'error')
      : toned('NO RUNTIME INSTALLED — GAMES LOAD FROM THE CDN', 'hint'));
  } else {
    for (const entry of state.runtime.installed) {
      lines.push(`${entry.version} · ${entry.label.toUpperCase()} · ${formatMegabytes(entry.bytes)} · ${entry.cores.length} CORES`);
      for (const issue of entry.issues.slice(0, 5)) details.push(toned(`${entry.version}: ${issue}`, 'error'));
      if (entry.issues.length > 5) details.push(toned(`${entry.version}: ${entry.issues.length - 5} MORE PROBLEMS`, 'error'));
    }
  }

  if (state.runtime.loaded) {
    const { ready, counted, systems } = offlineReadiness();
    for (const { info, launch, status } of systems) {
      const systemVersion = launch.version;
      if (status === 'no-chosen-core') details.push(toned(`${info.label}: NO ${launch.chosen.toUpperCase()} CORE IN EMULATORJS ${systemVersion}`, 'error'));
      else if (status === 'no-core') details.push(toned(`${info.label}: NO CORE IN EMULATORJS ${systemVersion}`, 'error'));
      else if (status === 'missing') details.push(toned(`${info.label}: ${launch.core || 'CORE'} NOT INSTALLED (EMULATORJS ${systemVersion})`, 'hint'));
      else if (status === 'unverified') details.push(toned(`${info.label}: EMULATORJS ${systemVersion} HAS NO FILE LIST, NOT VERIFIED`, 'hint'));
    }
    if (source === 'ONLINE') details.push(toned('SOURCE ONLINE: EVERY GAME LOADS FROM THE CDN, WHATEVER IS INSTALLED', 'hint'));
    lines.push(toned(`OFFLINE READY: ${ready} OF ${counted} SYSTEMS`, ready === counted ? 'ok' : 'hint'));
  }
  appendDiagnosticSection(root, 'EMULATORJS', lines, details);
}
