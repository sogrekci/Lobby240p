// Console frames (player.frame = console): the frame manifest
// (data/frames.json, geometry in consoleFrames.js) and the client copy of
// GET /api/frames, which says which pictures of the optional frame pack are
// installed in runtime/frames/<pack>/. The pictures are not part of
// Lobby240p; SETTINGS offers to download them. A system without an
// installed picture uses the arcade cabinet (arcade systems) or the CRT TV.

const FRAMES_POLL_MS = 700;
let framesPollTimer = null;
let framesManifestPromise = null;

function loadFramesManifest() {
  framesManifestPromise ||= fetch('data/frames.json')
    .then((response) => readJsonResponse(response, 'Frames manifest'))
    .catch((error) => {
      framesManifestPromise = null;
      throw error;
    });
  return framesManifestPromise;
}

// Never throws; without frame information every system uses the CRT TV.
async function loadFrameInfo() {
  try {
    const [manifest, status] = await Promise.all([
      loadFramesManifest(),
      fetch('/api/frames').then((response) => readJsonResponse(response, 'Frames request')),
    ]);
    state.frames = {
      loaded: true,
      manifest,
      pack: status.pack,
      installed: Array.isArray(status.installed) ? status.installed : [],
      complete: status.complete === true,
      totalBytes: Number(status.totalBytes) || 0,
      job: status.job || null,
    };
    if (framesJobActive()) scheduleFramesPoll();
    return true;
  } catch (error) {
    console.warn('Console frame information unavailable.', error);
    return false;
  }
}

function framesJobActive() {
  return state.frames.job?.status === 'running';
}

function frameUrl(file) {
  return `/runtime/frames/${state.frames.pack.id}/${encodeURIComponent(file)}`;
}

// { frame, url, tvFrame, tvUrl } for a system whose picture is installed,
// else null. player.consoleTv picks the television: one shared frame's TV
// for every system, or each system's own. A shared TV whose picture is not
// installed falls back to the system's own.
function installedConsoleFrame(systemId) {
  if (!state.frames.loaded) return null;
  const frame = LobbyConsoleFrames.frameFor(state.frames.manifest, systemId);
  if (!frame || !state.frames.installed.includes(frame.file)) return null;
  // A handheld is its own frame: it has no television to replace.
  const choice = frame.handheld ? 'own' : (effectiveSetting('player.consoleTv', systemId) || 'nes');
  const tvFrame = choice === 'own' ? null : LobbyConsoleFrames.tvFrameFor(state.frames.manifest, choice);
  const shared = tvFrame && tvFrame.key !== frame.key && state.frames.installed.includes(tvFrame.file) ? tvFrame : null;
  return { frame, url: frameUrl(frame.file), tvFrame: shared, tvUrl: shared ? frameUrl(shared.file) : null };
}

// Arcade systems (their EmulatorJS core) use the arcade cabinet when
// CONSOLE + TV has no picture for them.
const ARCADE_CORES = new Set(['arcade', 'mame2003']);

function isArcadeSystem(systemId) {
  return ARCADE_CORES.has(getSystemInfo(systemId).core);
}

// The frame CONSOLE + TV falls back to without a console picture.
function consoleFallbackFrame(systemId) {
  return isArcadeSystem(systemId) ? 'arcade' : 'crt-tv';
}

function framesPackCredit() {
  const pack = state.frames.pack;
  return pack ? `Pictures: ${String(pack.credit).replace(/\.$/, '')} — ${pack.license}, non-commercial use only.` : '';
}

// SETTINGS (global level): one row that installs, shows progress or cancels.
function frameInstallRows(level) {
  if (level !== 'global' || !state.frames.loaded) return [];
  if (framesJobActive()) {
    const job = state.frames.job;
    const percent = job.totalBytes > 0 ? Math.floor((job.doneBytes / job.totalBytes) * 100) : 0;
    return [{
      type: 'action',
      label: 'INSTALLING CONSOLE FRAMES',
      value: `${percent}%`,
      help: `Downloading and verifying ${job.doneFiles} of ${job.totalFiles} pictures (${formatMegabytes(job.doneBytes)} of ${formatMegabytes(job.totalBytes)}). ENTER cancels.`,
      run: cancelFramesInstall,
    }];
  }
  if (state.frames.complete) {
    return [{
      type: 'action',
      label: 'INSTALL CONSOLE FRAMES',
      value: 'INSTALLED',
      help: `The console frames are installed in runtime/frames/. ${framesPackCredit()}`,
      run: () => showStatus('THE CONSOLE FRAMES ARE ALREADY INSTALLED.', { scope: 'settings', transient: true }),
    }];
  }
  const manifestFiles = state.frames.manifest?.files || {};
  const remaining = Object.entries(manifestFiles)
    .filter(([name]) => !state.frames.installed.includes(name))
    .reduce((sum, [, file]) => sum + file.size, 0);
  return [{
    type: 'action',
    label: 'INSTALL CONSOLE FRAMES',
    value: formatMegabytes(remaining),
    help: `Download pictures of each console with a TV for the CONSOLE + TV frame into runtime/frames/. ${framesPackCredit()}`,
    run: startFramesInstall,
  }];
}

async function startFramesInstall() {
  try {
    const payload = await readJsonResponse(await fetch('/api/frames', { method: 'POST' }), 'Frames install');
    state.frames.job = payload.job;
    hideStatus('frames');
    scheduleFramesPoll();
    refreshFramesViews();
  } catch (error) {
    console.error('Console frames install could not start:', error);
    showStatus('THE CONSOLE FRAMES INSTALLATION COULD NOT START.', { scope: 'frames' });
  }
}

async function cancelFramesInstall() {
  try {
    const payload = await readJsonResponse(await fetch('/api/frames', { method: 'DELETE' }), 'Frames cancel');
    state.frames.job = payload.job;
  } catch (error) {
    console.error('Console frames install could not be cancelled:', error);
  }
  refreshFramesViews();
}

function scheduleFramesPoll() {
  clearTimeout(framesPollTimer);
  framesPollTimer = setTimeout(pollFramesInstall, FRAMES_POLL_MS);
}

async function pollFramesInstall() {
  const previous = state.frames.job;
  await loadFrameInfo();
  if (framesJobActive()) {
    refreshFramesViews();
    return;
  }
  const job = state.frames.job || previous;
  if (job?.status === 'done') {
    showStatus('CONSOLE FRAMES INSTALLED AND VERIFIED.', { scope: 'frames', transient: true });
  } else if (job?.status === 'failed') {
    showStatus(`THE CONSOLE FRAMES INSTALLATION FAILED — ${String(job.error || 'unknown error').toUpperCase()}.`, { scope: 'frames' });
  } else if (job?.status === 'cancelled') {
    showStatus('THE CONSOLE FRAMES INSTALLATION WAS CANCELLED.', { scope: 'frames', transient: true });
  }
  refreshFramesViews();
}

function refreshFramesViews() {
  if (state.discoveryMode === 'settings') renderSettingsMenu(state.activeDiscoveryIndex);
}

// ---------- Library Health ----------

function appendFrameDiagnostics(root) {
  if (!state.frames.loaded) {
    appendDiagnosticSection(root, 'CONSOLE FRAMES', ['CONSOLE FRAME INFORMATION UNAVAILABLE']);
    return;
  }
  const lines = [];
  const details = [];
  const total = Object.keys(state.frames.manifest?.files || {}).length;
  if (state.frames.installed.length === 0) {
    lines.push('NOT INSTALLED — ARCADE SYSTEMS USE THE ARCADE CABINET, OTHERS THE CRT TV (INSTALL CONSOLE FRAMES IN SETTINGS)');
  } else {
    lines.push(`${state.frames.installed.length} OF ${countOf(total, 'PICTURE')} INSTALLED`);
    let framed = 0;
    for (const system of state.systems) {
      if (installedConsoleFrame(system.id)) framed++;
      else if (isArcadeSystem(system.id)) details.push(`${getSystemInfo(system.id).label}: ARCADE CABINET`);
      else details.push(`${getSystemInfo(system.id).label}: CRT TV FRAME (NO CONSOLE PICTURE)`);
    }
    lines.push(`${framed} OF ${countOf(state.systems.length, 'SYSTEM')} HAVE A CONSOLE FRAME`);
  }
  appendDiagnosticSection(root, 'CONSOLE FRAMES', lines, details);
}
