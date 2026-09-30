// EmulatorJS runtime selection. Keeps the client copy of GET /api/runtime and
// decides, per launch, which EmulatorJS version to use and where to load it
// from, following the emulatorjs.version / emulatorjs.source settings:
//   auto    the installed runtime of that version when it has the system's
//           core, else the versioned CDN; the other source is the fallback
//   online  the versioned CDN only
//   offline the installed runtime only (PLAY is blocked when the core is
//           not installed), never a network request
// A version whose EmulatorJS has no core for the system blocks PLAY in every
// mode (e.g. DOS needs 4.2.2 or newer).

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
  };
  if (runtimeJobActive()) scheduleRuntimePoll();
}

// Never throws; without runtime information launches use the CDN (auto).
async function loadRuntimeInfo() {
  try {
    applyRuntimeInfo(await readJsonResponse(await fetch('/api/runtime'), 'Runtime request'));
    return true;
  } catch (error) {
    console.warn('Runtime information unavailable.', error);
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

function versionChoices() {
  const versions = new Set([state.runtime.reference || LobbyEmulatorJsRuntime.REFERENCE_VERSION]);
  for (const entry of state.runtime.downloadable) versions.add(entry.version);
  for (const entry of state.runtime.installed) versions.add(entry.version);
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
  const version = effectiveSetting('emulatorjs.version', systemId, romPath) || LobbyEmulatorJsRuntime.REFERENCE_VERSION;
  const source = effectiveSetting('emulatorjs.source') || 'auto';
  const result = { version, source, runtime: 'cdn', fallback: source === 'auto', blocked: null };

  const core = state.runtime.loaded ? emulatorCoreFor(version, ejsSystem) : undefined;
  if (core === null) {
    result.blocked = {
      code: 'no-core',
      badge: `⚠ NO CORE IN EMULATORJS ${version}`,
      message: `EMULATORJS ${version} HAS NO CORE FOR THIS SYSTEM — CHOOSE ANOTHER VERSION IN SETTINGS.`,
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
    if (state.runtime.loaded && !localReady) {
      result.blocked = {
        code: 'not-installed',
        badge: '⚠ CORE NOT INSTALLED',
        message: `CORE NOT INSTALLED FOR OFFLINE USE — INSTALL EMULATORJS ${version} IN SETTINGS OR SWITCH THE SOURCE TO AUTO.`,
      };
    }
    return result;
  }
  if (localReady) result.runtime = 'local';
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
    el.runtimeBadge.title = `${blocked.message} (opens SETTINGS)`;
  }
  return blocked;
}

el.runtimeBadge.addEventListener('click', () => {
  openSettingsScreen({ section: 'emulatorjs' });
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

// EmulatorJS system ids of the library's playable systems that use `version`.
function librarySystemsUsing(version) {
  return librarySystems()
    .filter((system) => (effectiveSetting('emulatorjs.version', system.id) || state.runtime.reference) === version)
    .map((system) => getSystemInfo(system.id).core)
    .filter(Boolean);
}

// Bytes still to download for the shared files and these systems' cores.
function remainingInstallBytes(version, ejsSystems) {
  const entry = state.runtime.downloadable.find((candidate) => candidate.version === version);
  if (!entry) return null;
  const installed = installedRuntime(version);
  const sharedDone = installed?.sharedComplete === true && installed.label !== 'unverified';
  let bytes = sharedDone ? 0 : entry.sharedBytes || 0;
  const cores = ejsSystems === 'all'
    ? Object.keys(entry.coreBytes || {})
    : [...new Set(ejsSystems.map((id) => emulatorCoreFor(version, id)).filter(Boolean))];
  for (const core of cores) {
    if (!installed?.cores?.includes(core)) bytes += entry.coreBytes?.[core] || 0;
  }
  return bytes;
}

// Install rows of the settings screen: the global level installs for the
// library or every core, the system level for that system; none per game.
function runtimeInstallRows(level, context) {
  if (!state.runtime.loaded || level === 'game') return [];
  const version = level === 'global'
    ? effectiveSetting('emulatorjs.version') || state.runtime.reference
    : effectiveSetting('emulatorjs.version', context.systemId) || state.runtime.reference;

  if (runtimeJobActive()) {
    const job = state.runtime.job;
    const percent = job.totalBytes > 0 ? Math.floor((job.doneBytes / job.totalBytes) * 100) : 0;
    return [{
      type: 'action',
      label: `INSTALLING ${job.version}`,
      value: job.status === 'finishing' ? 'FINISHING' : `${percent}%`,
      help: `Downloading and verifying ${job.doneFiles} of ${job.totalFiles} files (${formatMegabytes(job.doneBytes)} of ${formatMegabytes(job.totalBytes)}). ENTER cancels.`,
      run: cancelRuntimeInstall,
    }];
  }

  if (!state.runtime.downloadable.some((entry) => entry.version === version)) {
    const help = `Lobby240p cannot download EmulatorJS ${version}. Download that release from github.com/EmulatorJS/EmulatorJS/releases and extract its data/ folder into runtime/emulatorjs/${version}/.`;
    return [{ type: 'action', label: `INSTALL ${version}`, value: 'MANUAL', help, run: () => showStatus(help.toUpperCase(), { scope: 'settings' }) }];
  }

  const installRow = (label, systems, scope, help) => {
    const bytes = remainingInstallBytes(version, systems);
    const upToDate = bytes === 0;
    return {
      type: 'action',
      label,
      value: upToDate ? 'INSTALLED' : formatMegabytes(bytes),
      help: upToDate ? `Everything this needs from EmulatorJS ${version} is installed and verified.` : help,
      run: upToDate
        ? () => showStatus(`EMULATORJS ${version} IS ALREADY INSTALLED FOR THIS.`, { scope: 'settings', transient: true })
        : () => startRuntimeInstall(version, scope, scope === 'all' ? [] : systems),
    };
  };

  if (level === 'global') {
    return [
      installRow('INSTALL MY SYSTEMS', librarySystemsUsing(version), 'mine',
        `Download and verify EmulatorJS ${version} with the cores your library uses, for offline play.`),
      installRow('INSTALL ALL CORES', 'all', 'all',
        `Download and verify EmulatorJS ${version} with every core.`),
    ];
  }
  const ejsSystem = context.systemId ? getSystemInfo(context.systemId).core : null;
  if (!ejsSystem || level !== 'system') return [];
  return [installRow('INSTALL THIS SYSTEM', [ejsSystem], 'mine',
    `Download and verify EmulatorJS ${version} with this system's core.`)];
}

// One-line description of a version for the SETTINGS hint.
function versionHint(version) {
  const installed = installedRuntime(version);
  const parts = [`${version}: ${versionTag(version)}`];
  if (version === state.runtime.reference) parts.push('tested with Lobby240p');
  else parts.push('not tested with Lobby240p');
  if (installed) parts.push(`${formatMegabytes(installed.bytes)} on disk, ${installed.cores.length} cores`);
  else if (!state.runtime.downloadable.some((entry) => entry.version === version)) parts.push('manual install only');
  return parts.join(' · ');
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
    lines.push('RUNTIME INFORMATION UNAVAILABLE');
  } else if (state.runtime.installed.length === 0) {
    lines.push('NO RUNTIME INSTALLED — GAMES LOAD FROM THE CDN');
  } else {
    for (const entry of state.runtime.installed) {
      lines.push(`${entry.version} · ${entry.label.toUpperCase()} · ${formatMegabytes(entry.bytes)} · ${entry.cores.length} CORES`);
      for (const issue of entry.issues.slice(0, 5)) details.push(`${entry.version}: ${issue}`);
      if (entry.issues.length > 5) details.push(`${entry.version}: ${entry.issues.length - 5} MORE PROBLEMS`);
    }
  }

  if (state.runtime.loaded) {
    let ready = 0;
    let counted = 0;
    for (const system of librarySystems()) {
      const info = getSystemInfo(system.id);
      if (!info.core) continue;
      counted++;
      const systemVersion = effectiveSetting('emulatorjs.version', system.id) || state.runtime.reference;
      const core = emulatorCoreFor(systemVersion, info.core);
      const installed = installedRuntime(systemVersion);
      if (core === null) details.push(`${info.label}: NO CORE IN EMULATORJS ${systemVersion}`);
      else if (installed?.sharedComplete && (core === undefined || installed.cores.includes(core))) ready++;
      else details.push(`${info.label}: ${core || 'CORE'} NOT INSTALLED (EMULATORJS ${systemVersion})`);
    }
    lines.push(`OFFLINE READY: ${ready} OF ${counted} SYSTEMS`);
  }
  appendDiagnosticSection(root, 'EMULATORJS', lines, details);
}
