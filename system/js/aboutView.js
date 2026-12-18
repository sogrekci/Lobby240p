// SETTINGS → ABOUT (1.1; the server side is system/aboutInfo.js): the
// running version, WHAT'S NEW from its own changelog, and the version line
// of LIBRARY HEALTH. What /api/about says cannot change while the server
// runs, so it is read once per page. CHECK FOR UPDATES and UPDATE TO ask the
// server (system/appUpdater.js), which alone talks to GitHub.

const UPDATE_POLL_MS = 500;
const GIT_CLONE_HELP = 'This folder is a git clone: update it with git pull, then start Lobby240p again.';

let aboutRequest = null;
let updatePollTimer = null;

function validAbout(about) {
  return !!about && typeof about === 'object' && (about.version === null || typeof about.version === 'string') && Array.isArray(about.news);
}

// The server's answer, or null when it cannot be read (asked again then).
function loadAbout() {
  if (state.about.info) return Promise.resolve(state.about.info);
  aboutRequest ||= (async () => {
    try {
      const about = await readJsonResponse(await fetch('/api/about'), 'About');
      if (!validAbout(about)) throw new Error('About: unexpected answer');
      state.about.info = about;
      state.about.failed = false;
    } catch (error) {
      console.warn('The version could not be read.', error);
      state.about.failed = true;
    } finally {
      aboutRequest = null;
    }
    return state.about.info;
  })();
  return aboutRequest;
}

async function loadAboutSection() {
  state.about.failed = false;
  await loadAbout();
  refreshSettingsScreen();
}

// "1.1.0", "1.1.0 + GIT" in a git clone, "1.1.0 + CHANGES" for a copy
// between two releases.
function aboutVersionText(about) {
  if (!about.version) return 'VERSION UNKNOWN';
  if (about.git) return `${about.version} + GIT`;
  return about.unreleased ? `${about.version} + CHANGES` : about.version;
}

function aboutReleaseText(about) {
  if (!about.version) return 'CHANGELOG.md NAMES NO VERSION';
  if (about.unreleased) return `${about.git ? 'A GIT CLONE, ' : ''}WITH CHANGES AFTER ${about.version}`;
  return `RELEASED ${about.date}`;
}

// WHAT'S NEW is open (the section's rows are the changelog's entries).
function aboutShowsNews() {
  return !!state.settingsScreen?.aboutNews && !!state.about.info;
}

function aboutBanner(level) {
  const about = state.about.info;
  if (level !== 'global' || !about) return null;
  if (!aboutShowsNews()) return { title: `LOBBY240P ${aboutVersionText(about)}`, text: aboutReleaseText(about) };
  return about.unreleased
    ? { title: `WHAT'S NEW AFTER ${about.version || 'THE LAST RELEASE'}`, text: 'NOT RELEASED YET' }
    : { title: `WHAT'S NEW IN ${about.version}`, text: aboutReleaseText(about) };
}

function aboutRows(level) {
  if (level !== 'global' || !state.settingsScreen) return [];
  const about = state.about.info;
  if (!about && !state.about.failed && !aboutRequest) Promise.resolve().then(loadAboutSection);
  if (!state.about.updateAsked) {
    state.about.updateAsked = true;
    Promise.resolve().then(loadUpdateStatus).then(() => refreshSettingsScreen());
  }
  if (aboutShowsNews()) {
    return about.news.map((entry) => ({
      type: 'action',
      label: entry.title,
      value: String(entry.kind).toUpperCase(),
      className: 'is-about-news',
      help: entry.text,
      keysText: (gamepad) => (gamepad ? 'B BACK' : 'ESC BACK'),
      run: () => {},
    }));
  }
  const updates = about?.version ? [updateCheckRow(about), ...updateRows(about)] : [];
  let value = 'ENTER';
  let help = 'What changed in this version, entry by entry.';
  if (!about) {
    value = state.about.failed ? 'NOT READ' : '…';
    help = state.about.failed ? 'The version could not be read. Check the server, then try again with ENTER.' : 'Reading…';
  } else if (!about.news.length) {
    value = 'NOTHING';
    help = 'CHANGELOG.md lists nothing for this version.';
  }
  return [...updates, {
    type: 'action',
    label: 'WHAT\'S NEW',
    value,
    help,
    run: () => {
      if (!state.about.info) loadAboutSection();
      else if (state.about.info.news.length) showAboutNews(true);
    },
  }];
}

function showAboutNews(shown) {
  const screen = state.settingsScreen;
  screen.aboutNews = shown;
  screen.row = shown ? 0 : Math.max(0, aboutRows('global').findIndex((row) => row.label === 'WHAT\'S NEW'));
  renderSettingsScreen();
}

// BACK / B / Esc closes WHAT'S NEW first. False: SETTINGS closes.
function aboutBack() {
  if (!aboutShowsNews()) return false;
  showAboutNews(false);
  return true;
}

// ---------- CHECK FOR UPDATES, UPDATE TO ----------

// { version, git, latest: { version, date, size, oneClick, newer } | null,
//   ready: version | null, job } (GET /api/update), or null before it is read.
function applyUpdateStatus(payload) {
  if (!payload || typeof payload !== 'object' || !('latest' in payload) || !('job' in payload)) return;
  state.about.update = payload;
  if (updateJobActive()) scheduleUpdatePoll();
}

function updateJobActive() {
  return ['downloading', 'verifying', 'unpacking'].includes(state.about.update?.job?.status);
}

async function loadUpdateStatus() {
  try {
    applyUpdateStatus(await readJsonResponse(await fetch('/api/update'), 'Update status'));
  } catch (error) {
    console.warn('The update status could not be read.', error);
  }
}

// Asks the server; its status is kept also when it refuses. Throws with the
// reason.
async function requestUpdate(url, options) {
  const response = await fetch(url, options);
  let payload = null;
  try { payload = await response.json(); } catch (error) { /* reported below */ }
  applyUpdateStatus(payload);
  if (!response.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
}

function updateCheckRow(about) {
  const latest = state.about.update?.latest;
  const online = 'Asks GitHub for the latest release of Lobby240p. Lobby240p goes online for this only when you ask.';
  const row = { type: 'action', label: 'CHECK FOR UPDATES', value: 'NOT CHECKED', help: online, run: checkForUpdates };
  if (about.git) return { ...row, value: 'GIT PULL', help: GIT_CLONE_HELP };
  if (state.about.checking) return { ...row, value: 'CHECKING…' };
  if (state.about.checkFailed) return { ...row, value: 'NOT REACHED', className: 'is-about-warn' };
  if (!latest) return row;
  return latest.newer
    ? { ...row, value: `${latest.version} IS OUT`, className: 'is-about-ok', help: `${online} ${latest.version} was released${latest.date ? ` on ${latest.date}` : ''}.` }
    : { ...row, value: 'UP TO DATE', className: 'is-about-ok', help: `${online} ${about.version} is the latest.` };
}

// What can be done with the update found, or downloaded before.
function updateRows(about) {
  const update = state.about.update;
  if (!update || about.git) return [];
  const { job, latest, ready } = update;
  if (updateJobActive()) {
    if (job.status === 'downloading') {
      const progress = job.totalBytes > 0 ? Math.min(1, job.doneBytes / job.totalBytes) : 0;
      return [{
        type: 'action',
        label: `DOWNLOADING ${job.version}`,
        value: `${Math.floor(progress * 100)}% · CANCEL`,
        progress,
        help: `${formatMegabytes(job.doneBytes)} of ${formatMegabytes(job.totalBytes)}. You can go on using Lobby240p meanwhile. ENTER cancels.`,
        run: cancelUpdate,
      }];
    }
    const unpacking = job.status === 'unpacking';
    return [{
      type: 'action',
      label: unpacking ? `UNPACKING ${job.version}` : 'CHECKING THE SIGNATURE',
      value: '…',
      className: 'is-about-next',
      progress: unpacking && job.totalFiles ? job.doneFiles / job.totalFiles : 0,
      help: 'Only a version signed by Lobby240p\'s maintainer is ever installed.',
      run: () => {},
    }];
  }
  if (latest?.newer && latest.version !== ready) {
    if (!latest.oneClick) {
      const help = `${latest.version} has no signed package, so it cannot be installed with one click. Download its ZIP from github.com/sogrekci/Lobby240p/releases; the guide's Updating section says how to go on.`;
      return [{ type: 'action', label: `GET ${latest.version}`, value: 'BY HAND', help, run: () => showStatus(help.toUpperCase(), { scope: 'settings' }) }];
    }
    return [{
      type: 'action',
      label: `UPDATE TO ${latest.version}`,
      value: formatMegabytes(latest.size),
      className: 'is-about-next',
      help: `Downloads ${latest.version} from GitHub into runtime/ and checks its signature. Nothing changes until you start Lobby240p again. Your games, settings and saves stay where they are, and ${about.version} is kept.`,
      run: () => startUpdate(latest.version),
    }];
  }
  if (!ready) return [];
  const help = `${ready} is downloaded and its signature is checked. Stop Lobby240p, then start it with its start script (start.command, start.bat or start.sh): it starts ${ready}. Your games, settings and saves stay where they are.`;
  return [{ type: 'action', label: `${ready} IS READY`, value: 'START AGAIN', className: 'is-about-next', help, run: () => showStatus(`START LOBBY240P AGAIN TO USE ${ready}.`, { scope: 'settings', transient: true }) }];
}

async function checkForUpdates() {
  if (state.about.info?.git) {
    showStatus(GIT_CLONE_HELP.toUpperCase(), { scope: 'settings', transient: true });
    return;
  }
  if (state.about.checking || updateJobActive()) return;
  state.about.checking = true;
  state.about.checkFailed = false;
  refreshSettingsScreen();
  try {
    await requestUpdate('/api/update/check', { method: 'POST' });
    hideStatus('settings');
  } catch (error) {
    console.warn('Update check failed.', error);
    state.about.checkFailed = true;
    showStatus(`COULD NOT CHECK FOR UPDATES — ${String(error.message || 'unknown error').toUpperCase()}.`, { scope: 'settings' });
  } finally {
    state.about.checking = false;
    refreshSettingsScreen();
  }
}

async function startUpdate(version) {
  hideStatus('update');
  try {
    await requestUpdate('/api/update/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
    });
  } catch (error) {
    console.error('The update could not start:', error);
    showStatus(`THE UPDATE COULD NOT START — ${String(error.message || 'unknown error').toUpperCase()}.`, { scope: 'update' });
  }
  refreshSettingsScreen();
}

async function cancelUpdate() {
  try {
    await requestUpdate('/api/update/install', { method: 'DELETE' });
  } catch (error) {
    console.error('The update could not be cancelled:', error);
  }
  refreshSettingsScreen();
}

function scheduleUpdatePoll() {
  clearTimeout(updatePollTimer);
  updatePollTimer = setTimeout(pollUpdate, UPDATE_POLL_MS);
}

// Until the job ends; the result is said also when SETTINGS is closed.
async function pollUpdate() {
  await loadUpdateStatus();
  if (updateJobActive()) {
    scheduleUpdatePoll();
  } else {
    const job = state.about.update?.job;
    if (job?.status === 'done') {
      showStatus(`LOBBY240P ${job.version} IS DOWNLOADED AND CHECKED — START LOBBY240P AGAIN TO USE IT.`, { scope: 'update', transient: true });
    } else if (job?.status === 'failed') {
      showStatus(`THE UPDATE TO ${job.version} FAILED — ${String(job.error || 'unknown error').toUpperCase()}. NOTHING WAS CHANGED.`, { scope: 'update' });
    } else if (job?.status === 'cancelled') {
      showStatus(`THE UPDATE TO ${job.version} WAS CANCELLED.`, { scope: 'update', transient: true });
    }
  }
  refreshSettingsScreen();
}

// LIBRARY HEALTH starts with it: what a report of a problem needs to say.
function appendAboutDiagnostics(root, about) {
  if (!about) {
    appendDiagnosticSection(root, 'LOBBY240P', [toned('THE VERSION COULD NOT BE READ', 'warn')]);
    return;
  }
  appendDiagnosticSection(root, 'LOBBY240P', [
    `VERSION ${aboutVersionText(about)} · ${aboutReleaseText(about)}`,
  ], [`NODE.JS ${about.node} · ${about.platform} · STARTED FROM ${about.startedFrom}`]);
}
