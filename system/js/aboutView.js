// SETTINGS → ABOUT (1.1; the server side is system/aboutInfo.js): the
// running version, WHAT'S NEW from its own changelog, and the version line
// of LIBRARY HEALTH. What /api/about says cannot change while the server
// runs, so it is read once per page.

let aboutRequest = null;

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
  let value = 'ENTER';
  let help = 'What changed in this version, entry by entry.';
  if (!about) {
    value = state.about.failed ? 'NOT READ' : '…';
    help = state.about.failed ? 'The version could not be read. Check the server, then try again with ENTER.' : 'Reading…';
  } else if (!about.news.length) {
    value = 'NOTHING';
    help = 'CHANGELOG.md lists nothing for this version.';
  }
  return [{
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
