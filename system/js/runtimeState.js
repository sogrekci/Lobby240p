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
  };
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
function resolveLaunchRuntime(systemId, ejsSystem) {
  const version = effectiveSetting('emulatorjs.version', systemId) || LobbyEmulatorJsRuntime.REFERENCE_VERSION;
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
function updateRuntimeBadge(systemId, ejsSystem) {
  const resolution = systemId && ejsSystem ? resolveLaunchRuntime(systemId, ejsSystem) : null;
  const blocked = resolution?.blocked || null;
  el.runtimeBadge.hidden = !blocked;
  if (blocked) {
    el.runtimeBadge.textContent = blocked.badge;
    el.runtimeBadge.title = `${blocked.message} (opens SETTINGS)`;
  }
  return blocked;
}

el.runtimeBadge.addEventListener('click', () => {
  if (state.discoveryMode !== 'settings') showSettingsMenu();
});
