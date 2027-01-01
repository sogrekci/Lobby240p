// INSTALL CHEATS in SETTINGS → CHEATS (1.2; the server side is
// cheatInstaller.js): one row that downloads the console and the arcade
// cheats together, and once they are there updates or removes both. The
// download goes on with SETTINGS closed; its end is said at the bottom.

const CHEATS_POLL_MS = 700;
const cheatInstall = { installed: null, job: null, downloadBytes: 0, timer: null, asking: false };

const cheatInstallActive = () => ['running', 'checking'].includes(cheatInstall.job?.status);

// From GET /api/cheats (libraryFoldersView.js reads it for the folder).
function applyCheatInstall({ installed = null, job = null, downloadBytes = 0 }) {
  Object.assign(cheatInstall, { installed, job, downloadBytes });
  if (cheatInstallActive()) scheduleCheatsPoll();
}

function scheduleCheatsPoll() {
  clearTimeout(cheatInstall.timer);
  cheatInstall.timer = setTimeout(pollCheatInstall, CHEATS_POLL_MS);
}

async function pollCheatInstall() {
  try {
    cheatInstall.job = (await readJsonResponse(await fetch('/api/cheats/install'), 'Cheats install status')).job;
  } catch (error) {
    console.warn('Cheats install status unavailable.', error);
  }
  if (cheatInstallActive()) {
    scheduleCheatsPoll();
    refreshSettingsScreen();
    return;
  }
  const { job } = cheatInstall;
  await readCheatInstall();
  if (job?.status === 'done' && job.unchanged) showStatus('THE CHEATS ARE UP TO DATE — NOTHING WAS DOWNLOADED.', { scope: 'cheats', transient: true });
  else if (job?.status === 'done') showStatus('CHEATS INSTALLED — THEY ARE IN THE PAUSE MENU OF THE GAMES THAT HAVE SOME.', { scope: 'cheats', transient: true });
  else if (job?.status === 'cancelled') showStatus('THE CHEATS DOWNLOAD WAS CANCELLED.', { scope: 'cheats', transient: true });
  else if (job?.status === 'failed') showStatus(`THE CHEATS COULD NOT BE INSTALLED — ${String(job.error || 'unknown error').toUpperCase()}.`, { scope: 'cheats' });
}

async function readCheatInstall() {
  try {
    applyCheatInstall(await readJsonResponse(await fetch('/api/cheats'), 'Cheats'));
  } catch (error) {
    console.error('The installed cheats could not be read:', error);
  }
  refreshSettingsScreen();
}

// action: install, cancel or remove.
async function changeCheatInstall(action) {
  if (cheatInstall.asking) return;
  cheatInstall.asking = true;
  try {
    const response = await fetch('/api/cheats/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    cheatInstall.job = (await readJsonResponse(response, `Cheats ${action}`)).job;
    hideStatus('cheats');
  } catch (error) {
    console.error(`Cheats ${action} failed:`, error);
    showStatus(`THE CHEATS COULD NOT BE ${action === 'remove' ? 'REMOVED' : action === 'cancel' ? 'CANCELLED' : 'INSTALLED'}.`, { scope: 'cheats' });
  } finally {
    cheatInstall.asking = false;
  }
  if (cheatInstallActive()) {
    scheduleCheatsPoll();
    refreshSettingsScreen();
  } else await readCheatInstall();
}

const aboutMegabytes = (bytes) => `ABOUT ${Math.max(1, Math.round(bytes / 1048576))} MB`;
const CHEATS_SOURCES_TEXT = 'From libretro-database (CC BY-SA 4.0) and FBNeo-cheats (states no licence). Lobby240p does not make or check them.';

function cheatInstallRow() {
  const { installed, job, downloadBytes } = cheatInstall;
  if (cheatInstallActive()) {
    const progress = job.totalBytes > 0 ? Math.min(1, job.doneBytes / job.totalBytes) : 0;
    return folderAction({
      label: 'INSTALLING CHEATS',
      value: `${Math.floor(progress * 100)}% · CANCEL`,
      progress,
      help: `${formatMegabytes(job.doneBytes)} of ${formatMegabytes(job.totalBytes)}. You can go on using Lobby240p meanwhile. ENTER cancels.`,
      run: () => changeCheatInstall('cancel'),
    });
  }
  if (installed) {
    return folderAction({
      label: 'INSTALLED CHEATS',
      value: LobbySavesClient.formatSaveTime(installed.installedAt).slice(0, 10),
      help: `${cheatsInFolderText(installed) || 'The files cannot be read: update them'}. ENTER updates or removes them.`,
      run: () => setLibraryFoldersMode('edit', { target: 'installed' }),
    });
  }
  return folderAction({
    label: 'INSTALL CHEATS',
    value: aboutMegabytes(downloadBytes),
    help: `Cheats for about 19,600 console games and versions, and 3,400 arcade games. ${CHEATS_SOURCES_TEXT} Downloaded only when you choose it.`,
    run: () => changeCheatInstall('install'),
  });
}

function cheatInstallEditRows() {
  const change = (action) => {
    backToLibraryFolderList('installed');
    changeCheatInstall(action);
  };
  return [
    folderAction({
      label: 'UPDATE',
      value: aboutMegabytes(cheatInstall.downloadBytes).replace('ABOUT', 'UP TO'),
      help: `Asks for newer files, and downloads them only when there are some; the ones you have stay until the new ones are there. ${CHEATS_SOURCES_TEXT}`,
      run: () => change('install'),
    }),
    folderAction({
      label: 'REMOVE',
      className: 'is-folder-warn',
      help: 'Deletes runtime/cheats/. Your CHEATS FOLDER and your saves stay.',
      run: () => change('remove'),
    }),
    folderAction({ label: 'CANCEL', value: 'BACK', help: 'Nothing changes.', run: () => backToLibraryFolderList('installed') }),
  ];
}
