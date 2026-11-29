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
// A picture measured for one core (`core`: the DS frame lines up with
// melonDS's screen gap) is not used with another one (emulatorjs.core,
// Phase 7.4d). Returns the core that runs instead, or null.
function frameCoreMismatch(frame, systemId, romPath = null) {
  if (!frame?.core) return null;
  const launch = launchCoreFor(systemId, romPath);
  const runs = launch.core || launch.chosen;
  return runs && runs !== frame.core ? runs : null;
}

// Why an installed console picture is not used for this game, or null.
function consoleFrameCoreNote(systemId, romPath = null) {
  if (!state.frames.loaded) return null;
  const frame = LobbyConsoleFrames.frameFor(state.frames.manifest, systemId);
  if (!frame || !state.frames.installed.includes(frame.file)) return null;
  const runs = frameCoreMismatch(frame, systemId, romPath);
  return runs ? `The ${getSystemInfo(systemId).label} picture lines up with the ${frame.core.toUpperCase()} core; with ${runs.toUpperCase()} it uses the ${consoleFallbackFrame(systemId) === 'arcade' ? 'arcade cabinet' : 'CRT TV'}.` : null;
}

// The core a console picture is measured for, as a sentence, or null. FRAMES
// and the EMULATOR core row show it at every level, whatever core that level
// runs (Phase 7.6c): a core chosen for one game hid it everywhere else.
function consoleFrameCoreRule(systemId) {
  if (!state.frames.loaded) return null;
  const frame = LobbyConsoleFrames.frameFor(state.frames.manifest, systemId);
  if (!frame?.core) return null;
  return `The ${getSystemInfo(systemId).label} console picture needs the ${frame.core.toUpperCase()} core; other cores use the ${consoleFallbackFrame(systemId) === 'arcade' ? 'arcade cabinet' : 'CRT TV'}.`;
}

function installedConsoleFrame(systemId, romPath = null) {
  if (!state.frames.loaded) return null;
  const frame = LobbyConsoleFrames.frameFor(state.frames.manifest, systemId);
  if (!frame || !state.frames.installed.includes(frame.file)) return null;
  if (frameCoreMismatch(frame, systemId, romPath)) return null;
  // A handheld is its own frame: it has no television to replace.
  const choice = frame.handheld ? 'own' : (effectiveSetting('player.consoleTv', systemId, romPath) || 'nes');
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
      progress: percent / 100,
      help: `Downloading and verifying ${job.doneFiles} of ${job.totalFiles} pictures (${formatMegabytes(job.doneBytes)} of ${formatMegabytes(job.totalBytes)}). ENTER cancels.`,
      run: cancelFramesInstall,
    }];
  }
  const manifestFiles = state.frames.manifest?.files || {};
  const rows = [];
  if (state.frames.complete) {
    rows.push({
      type: 'action',
      label: 'INSTALL CONSOLE FRAMES',
      value: 'INSTALLED',
      help: `The console frames are installed in runtime/frames/. ENTER checks every picture and downloads a damaged one again. ${framesPackCredit()}`,
      run: startFramesInstall,
    });
  } else {
    const remaining = Object.entries(manifestFiles)
      .filter(([name]) => !state.frames.installed.includes(name))
      .reduce((sum, [, file]) => sum + file.size, 0);
    rows.push({
      type: 'action',
      label: 'INSTALL CONSOLE FRAMES',
      value: formatMegabytes(remaining),
      help: `Download pictures of each console with a TV for the CONSOLE + TV frame into runtime/frames/. ${framesPackCredit()}`,
      run: startFramesInstall,
    });
  }
  if (state.frames.installed.length > 0) {
    const bytes = state.frames.installed.reduce((sum, name) => sum + (manifestFiles[name]?.size || 0), 0);
    const confirming = framesRemoveConfirming();
    rows.push({
      type: 'action',
      label: 'REMOVE CONSOLE FRAMES',
      value: confirming ? 'PRESS AGAIN' : formatMegabytes(bytes),
      help: confirming
        ? 'Press ENTER again to delete the pictures. Anything else cancels.'
        : 'Delete the downloaded pictures from runtime/frames/. Consoles use the CRT TV again; INSTALL CONSOLE FRAMES brings them back.',
      run: removeFramesPack,
    });
  }
  return rows;
}

// REMOVE CONSOLE FRAMES needs a second ENTER within FRAMES_REMOVE_CONFIRM_MS.
const FRAMES_REMOVE_CONFIRM_MS = 4000;
let framesRemoveUntil = 0;

function framesRemoveConfirming() {
  return framesRemoveUntil > Date.now();
}

async function removeFramesPack() {
  if (!framesRemoveConfirming()) {
    framesRemoveUntil = Date.now() + FRAMES_REMOVE_CONFIRM_MS;
    refreshFramesViews();
    setTimeout(() => {
      if (!framesRemoveConfirming()) refreshFramesViews();
    }, FRAMES_REMOVE_CONFIRM_MS + 50);
    return;
  }
  framesRemoveUntil = 0;
  try {
    await readJsonResponse(await fetch('/api/frames/remove', { method: 'POST' }), 'Frames remove');
    showStatus('THE CONSOLE FRAMES WERE REMOVED.', { scope: 'frames', transient: true });
  } catch (error) {
    console.error('Console frames could not be removed:', error);
    showStatus('THE CONSOLE FRAMES COULD NOT BE REMOVED.', { scope: 'frames' });
  }
  await loadFrameInfo();
  refreshFramesViews();
}

// Library Health: a full SHA-256 check of the installed pictures.
async function loadFrameVerification() {
  state.frames.verification = null;
  if (!state.frames.installed.length) return;
  try {
    const result = await readJsonResponse(await fetch('/api/frames/verify'), 'Frames verify');
    if (!Array.isArray(result?.verified) || !Array.isArray(result?.damaged)) throw new Error('Frames verify has an unexpected shape');
    state.frames.verification = result;
  } catch (error) {
    console.warn('Console frames could not be verified.', error);
  }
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
    // Installing the pictures is asking for them (Phase 7.5c): the global
    // frame becomes CONSOLE + TV; system and game values stay.
    if (effectiveSetting('player.frame') !== 'console') {
      saveSettingChange({ level: 'global' }, 'player.frame', 'console');
      showStatus('CONSOLE FRAMES INSTALLED AND VERIFIED — CONSOLE + TV IS NOW THE FRAME.', { scope: 'frames', transient: true });
    } else {
      showStatus('CONSOLE FRAMES INSTALLED AND VERIFIED.', { scope: 'frames', transient: true });
    }
  } else if (job?.status === 'failed') {
    showStatus(`THE CONSOLE FRAMES INSTALLATION FAILED — ${String(job.error || 'unknown error').toUpperCase()}.`, { scope: 'frames' });
  } else if (job?.status === 'cancelled') {
    showStatus('THE CONSOLE FRAMES INSTALLATION WAS CANCELLED.', { scope: 'frames', transient: true });
  }
  refreshFramesViews();
}

function refreshFramesViews() {
  refreshActiveScreen();
}

// ---------- Library Health ----------

function appendFrameDiagnostics(root) {
  if (!state.frames.loaded) {
    appendDiagnosticSection(root, 'CONSOLE FRAMES', [toned('CONSOLE FRAME INFORMATION UNAVAILABLE', 'error')]);
    return;
  }
  const lines = [];
  const details = [];
  const total = Object.keys(state.frames.manifest?.files || {}).length;
  if (state.frames.installed.length === 0) {
    lines.push(toned('NOT INSTALLED — ARCADE SYSTEMS USE THE ARCADE CABINET, OTHERS THE CRT TV (INSTALL CONSOLE FRAMES IN SETTINGS)', 'hint'));
  } else {
    lines.push(`${state.frames.installed.length} OF ${countOf(total, 'PICTURE')} INSTALLED`);
    const verification = state.frames.verification;
    if (verification) {
      if (verification.damaged.length === 0) lines.push(toned(`${countOf(verification.verified.length, 'PICTURE')} VERIFIED (SHA-256)`, 'ok'));
      for (const name of verification.damaged) details.push(toned(`${name}: DAMAGED — INSTALL CONSOLE FRAMES IN SETTINGS DOWNLOADS IT AGAIN`, 'error'));
    }
    let framed = 0;
    const systems = librarySystems();
    for (const system of systems) {
      if (installedConsoleFrame(system.id)) framed++;
      else if (isArcadeSystem(system.id)) details.push(`${getSystemInfo(system.id).label}: ARCADE CABINET`);
      else details.push(`${getSystemInfo(system.id).label}: CRT TV FRAME (NO CONSOLE PICTURE)`);
    }
    lines.push(`${framed} OF ${countOf(systems.length, 'SYSTEM')} HAVE A CONSOLE FRAME`);
  }
  appendDiagnosticSection(root, 'CONSOLE FRAMES', lines, details);
}
