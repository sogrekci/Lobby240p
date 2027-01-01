// The demo library (Phase 7.4b; the server side is system/demoLibrary.js):
// fictional games on ten systems, for looking around Lobby240p before adding
// games of your own. An empty library asks once the user enters (CHOOSE MY
// GAMES FOLDER / TRY THE DEMO / NOT NOW / NEVER ASK; the demo only when it
// can be installed; NEVER ASK turns ui.demoPrompt off), and
// SETTINGS → LIBRARY DATA → DEMO LIBRARY installs or removes it. Removing it
// also forgets the demo games' plays, Favorites, collection entries and
// settings lines (their paths all start with /games/demo/), and asks whether
// the user's own settings go back to the defaults too.

const DEMO_ROM_PREFIX = '/games/demo/';
const DEMO_PROMPT_CHOICES = Object.freeze([
  Object.freeze({ id: 'folder', label: 'CHOOSE MY GAMES FOLDER' }),
  Object.freeze({ id: 'try', label: 'TRY THE DEMO' }),
  Object.freeze({ id: 'later', label: 'NOT NOW' }),
  Object.freeze({ id: 'never', label: 'NEVER ASK' }),
]);

function isDemoRomPath(romPath) {
  return typeof romPath === 'string' && romPath.startsWith(DEMO_ROM_PREFIX);
}

// A system shown from the demo library (its id never also names a system
// with games of its own).
function isDemoSystem(systemId) {
  return !!systemId && state.detectedSystems.some((system) => system.id === systemId && system.demo === true);
}

function demoSystemCount(status = state.demo.status) {
  return Object.keys(status?.systems || {}).length;
}

// The server's demo status; null when it cannot be read.
async function loadDemoStatus() {
  try {
    const status = await readJsonResponse(await fetch('/api/demo'), 'Demo status');
    state.demo.status = status && typeof status === 'object' && !Array.isArray(status) ? status : null;
  } catch (error) {
    state.demo.status = null;
  }
  return state.demo.status;
}

// The games of the demo systems shown now are dropped from the cache (a new
// install picks other games).
function forgetDemoGames() {
  for (const system of state.detectedSystems) {
    if (system.demo) delete state.cache[system.id];
  }
  for (const id of Object.keys(state.demo.status?.systems || {})) delete state.cache[id];
}

async function changeDemo(action) {
  if (state.demo.busy) return false;
  state.demo.busy = true;
  refreshActiveScreen();
  try {
    const response = await fetch('/api/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    forgetDemoGames();
    state.demo.status = await readJsonResponse(response, `Demo ${action}`);
    forgetDemoGames();
    hideStatus('demo');
    return true;
  } catch (error) {
    console.error(`Demo ${action} failed:`, error);
    showStatus(`THE DEMO COULD NOT BE ${action === 'install' ? 'INSTALLED' : 'REMOVED'} — CHECK THE runtime/ FOLDER.`, { scope: 'demo' });
    return false;
  } finally {
    state.demo.busy = false;
    refreshActiveScreen();
  }
}

function installDemo() {
  return withoutRestart(addDemo);
}

async function addDemo() {
  if (!await changeDemo('install')) return false;
  state.demo.offered = true;
  if (isScreenOpen()) closeScreen();
  await init();
  showStatus(`DEMO LIBRARY INSTALLED — ${demoSystemCount()} SYSTEMS OF FICTIONAL GAMES. SETTINGS → LIBRARY DATA REMOVES IT.`, { scope: 'demo', transient: true });
  return true;
}

// The demo games' records: play history, Favorites, the last selection and
// collection entries.
async function forgetDemoRecords() {
  const current = LobbyLibraryState.load();
  const games = Object.fromEntries(Object.entries(current.games).filter(([, record]) => !isDemoRomPath(record.romPath)));
  const demoSystems = new Set(state.detectedSystems.filter((system) => system.demo).map((system) => system.id));
  const selection = current.selection && (isDemoRomPath(current.selection.romPath) || demoSystems.has(current.selection.systemId))
    ? null : current.selection;
  if (Object.keys(games).length !== Object.keys(current.games).length || selection !== current.selection) {
    LobbyLibraryState.save({ ...current, games, selection });
    await flushLibraryState();
  }
  const store = state.customCollections;
  if (store.loaded && !store.readError) {
    let changed = false;
    const collections = store.doc.collections.map((collection) => {
      const kept = collection.games.filter(([, romPath]) => !isDemoRomPath(romPath));
      if (kept.length === collection.games.length) return collection;
      changed = true;
      return { ...collection, games: kept };
    });
    if (changed) await saveCustomCollections({ ...store.doc, collections });
  }
}

// The settings the user made: every line but the default file's system
// lines and the demo games' own lines.
function userSettingsEntries() {
  const defaults = LobbySettingsSchema.SYSTEM_DEFAULTS;
  return state.settings.entries.filter((entry) => (
    !isDemoRomPath(entry.scope.gamePath) &&
    !(entry.scope.level === 'system' && defaults.some((line) => (
      line.systemId === entry.scope.systemId && line.key === entry.key && line.value === entry.value
    )))
  ));
}

// The demo games' own settings lines go with the demo (100 per request).
async function forgetDemoSettings() {
  const changes = state.settings.entries
    .filter((entry) => entry.scope.level === 'game' && isDemoRomPath(entry.scope.gamePath))
    .map((entry) => ({ level: 'game', systemId: entry.scope.systemId, gamePath: entry.scope.gamePath, key: entry.key, value: null }));
  for (let index = 0; index < changes.length; index += 100) {
    const response = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: changes.slice(index, index + 100) }),
    });
    applySettingsPayload(await readJsonResponse(response, 'Settings save'));
  }
}

// resetSettings: the user's settings go back to the defaults too (RESET ALL
// SETTINGS, which keeps the old file as a backup).
function removeDemo(options) {
  return withoutRestart(() => dropDemo(options));
}

async function dropDemo({ resetSettings = false } = {}) {
  if (!await changeDemo('remove')) return false;
  // Before init(): state.detectedSystems still names the demo systems.
  await forgetDemoRecords();
  if (isScreenOpen()) closeScreen();
  await state.settingsSaveChain;
  let settingsText = '';
  try {
    if (resetSettings) {
      await requestSettingsReset({ level: 'global' });
      settingsText = ' YOUR SETTINGS ARE BACK TO THE DEFAULTS — THE OLD FILE IS settings/lobby240p.conf.bak.';
    } else {
      await forgetDemoSettings();
    }
  } catch (error) {
    console.error('Settings after the demo could not be changed:', error);
    settingsText = ' THE SETTINGS COULD NOT BE CHANGED — CHECK THE settings/ FOLDER.';
    await loadSettings();
  }
  await init();
  showStatus(`DEMO LIBRARY REMOVED.${settingsText}`, { scope: 'demo', transient: !settingsText.includes('COULD NOT') });
  return true;
}

// REMOVE asks first, and about the user's settings when there are any.
function requestDemoRemoval() {
  if (state.demo.busy) return;
  const changed = userSettingsEntries().length;
  const paragraphs = [
    'This deletes runtime/demo/ and forgets the demo games\' plays, Favorites, collection entries and settings. Your own games are not touched.',
  ];
  if (changed) {
    paragraphs.push(`You have ${countOf(changed, 'SETTING').toLowerCase()} of your own. Reset ${changed === 1 ? 'it' : 'them'} to the default${changed === 1 ? '' : 's'} as well? The old settings file is kept as settings/lobby240p.conf.bak.`);
  } else {
    // Why there is no KEEP / RESET choice (Phase 7.7b).
    paragraphs.push('Your settings are all at their defaults, so there are none to keep or reset.');
  }
  openChoiceScreen({
    id: 'demo-remove',
    title: 'REMOVE THE DEMO LIBRARY?',
    paragraphs,
    choices: changed
      ? [{ id: 'keep', label: 'REMOVE · KEEP MY SETTINGS' }, { id: 'reset', label: 'REMOVE · RESET MY SETTINGS' }, { id: 'cancel', label: 'CANCEL' }]
      : [{ id: 'keep', label: 'REMOVE' }, { id: 'cancel', label: 'CANCEL' }],
    busyChoice: 'keep',
    onChoice: (id) => {
      if (id === 'cancel') {
        returnToDemoRow();
        return;
      }
      removeDemo({ resetSettings: id === 'reset' }).catch((error) => console.error('Demo removal failed:', error));
    },
    onBack: returnToDemoRow,
  });
}

// CANCEL: back to SETTINGS → LIBRARY DATA, on the DEMO LIBRARY row.
function returnToDemoRow() {
  closeScreen();
  openSettingsScreen({ section: 'library-data' }).then(() => {
    const screen = state.settingsScreen;
    if (!screen) return;
    const rows = settingsSectionRows(currentSettingsSection(), screen.level, screen.context);
    const index = rows.findIndex((row) => row.label === 'DEMO LIBRARY');
    if (index >= 0) {
      screen.row = index;
      refreshActiveScreen();
    }
  }).catch((error) => console.error('SETTINGS failed:', error));
}

// The DEMO LIBRARY row of SETTINGS → LIBRARY DATA (none while the server's
// status is unknown).
function demoLibraryRows() {
  const status = state.demo.status;
  if (!status) return [];
  if (!status.installed && !status.poolEntries) return [];
  const hidden = status.installed ? demoSystemsHidden().length : 0;
  let help;
  if (state.demo.busy) help = 'Working…';
  else if (status.installed) {
    help = `Installed in runtime/demo/: ${demoSystemCount(status)} systems of fictional games${hidden ? ` (${hidden} hidden by your own games)` : ''}. Removing it deletes runtime/demo/ and forgets the demo games' plays, Favorites, collection entries and settings; it asks whether your own settings go back to the defaults too.`;
  } else {
    help = 'Install fictional games on ten systems, with pictures and preview videos, into runtime/demo/ to look around Lobby240p. Nothing is downloaded. PLAY shows a game\'s preview video on the TV instead of a game, and a system with games of your own hides its demo.';
  }
  return [{
    type: 'action',
    label: 'DEMO LIBRARY',
    value: state.demo.busy ? 'WORKING' : status.installed ? 'REMOVE' : 'INSTALL',
    help,
    run: () => {
      if (state.demo.busy) return;
      if (status.installed) requestDemoRemoval();
      else installDemo().catch((error) => console.error('Demo install failed:', error));
    },
  }];
}

// Installed demo systems that are not shown: the library has games of its own there.
function demoSystemsHidden() {
  const shown = new Set(state.detectedSystems.filter((system) => system.demo).map((system) => system.id));
  return Object.keys(state.demo.status?.systems || {}).filter((id) => !shown.has(id));
}

// LIBRARY HEALTH: the demo, when installed.
function appendDemoDiagnostics(root) {
  const status = state.demo.status;
  if (!status?.installed) return;
  const hidden = demoSystemsHidden();
  appendDiagnosticSection(root, 'DEMO LIBRARY', [
    `INSTALLED IN runtime/demo/ — ${countOf(demoSystemCount(status) - hidden.length, 'SYSTEM')} SHOWN`,
  ], [
    ...hidden.map((id) => `${getSystemInfo(id).label.toUpperCase()}: HIDDEN — YOUR OWN GAMES ARE SHOWN`),
    state.detectedSystems.some((system) => system.hasGames && !system.demo)
      ? toned('YOU HAVE GAMES OF YOUR OWN NOW: SETTINGS → LIBRARY DATA → DEMO LIBRARY REMOVES THE DEMO.', 'hint')
      : toned('SETTINGS → LIBRARY DATA → DEMO LIBRARY REMOVES IT.', 'hint'),
  ]);
}

// ---------- a question with choices (a screen) ----------
// { id, title, paragraphs, choices: [{ id, label }], onChoice(id), onBack,
// busyChoice }: arrows or the D-pad choose, Enter / A confirms, Esc / B is
// onBack; the mouse clicks a choice. While the demo is busy the busyChoice
// reads WORKING… and nothing runs.

function openChoiceScreen(config) {
  const dialog = { ...config, choice: 0 };
  state.choiceScreen = dialog;
  const move = (delta) => {
    dialog.choice = (dialog.choice + delta + dialog.choices.length) % dialog.choices.length;
    renderChoiceScreen();
  };
  openScreen({
    id: dialog.id,
    choiceDialog: true,
    commands: {
      up: () => move(-1),
      down: () => move(1),
      left: () => move(-1),
      right: () => move(1),
      primary: () => runChoice(dialog.choices[dialog.choice].id),
      back: () => (dialog.onBack ? dialog.onBack() : closeScreen()),
    },
    refresh: renderChoiceScreen,
    onClose: () => {
      if (state.choiceScreen === dialog) state.choiceScreen = null;
    },
  });
  renderChoiceScreen();
}

function runChoice(id) {
  const dialog = state.choiceScreen;
  if (!dialog || state.demo.busy) return;
  dialog.onChoice(id);
}

function renderChoiceScreen() {
  const dialog = state.choiceScreen;
  if (!dialog || !isScreenOpen(dialog.id)) return;
  const head = screenNode('div', 'es-screen-head');
  head.appendChild(screenNode('h2', 'es-screen-title', dialog.title));
  const body = screenNode('div', 'es-screen-report es-demo-prompt');
  for (const text of dialog.paragraphs) body.appendChild(screenNode('p', 'es-screen-help', text));
  const choices = screenNode('div', 'es-demo-choices');
  choices.setAttribute('role', 'listbox');
  choices.setAttribute('aria-label', dialog.title);
  dialog.choices.forEach((choice, index) => {
    const active = index === dialog.choice;
    const button = screenNode('button', 'es-demo-choice', state.demo.busy && choice.id === dialog.busyChoice ? 'WORKING…' : choice.label);
    button.classList.toggle('active', active);
    button.type = 'button';
    button.tabIndex = -1;
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.addEventListener('click', () => {
      dialog.choice = index;
      runChoice(choice.id);
    });
    choices.appendChild(button);
  });
  body.appendChild(choices);
  const gamepad = currentInputDevice() === 'gamepad';
  const foot = screenNode('p', 'es-screen-keys', gamepad ? 'D-PAD CHOOSE · A CONFIRM · B BACK' : '↑ ↓ CHOOSE · ENTER CONFIRM · ESC BACK');
  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', dialog.title);
  el.screen.replaceChildren(head, body, foot);
}

// ---------- the empty library's question ----------

// CHOOSE MY GAMES FOLDER: SETTINGS → LIBRARY FOLDERS with the folder
// browser at the places; a folder chosen there is read at once.
function chooseGamesFolder() {
  closeScreen();
  openSettingsScreen({ section: 'library-folders' });
  startLibraryFolderBrowser('library');
}

// Asked once per page, after the splash, when the library is empty and
// ui.demoPrompt is on; TRY THE DEMO only when the demo can be installed.
function maybeOfferDemo() {
  const demo = state.demo;
  if (isDevicePage() || demo.offered || !demo.entered || !demo.libraryEmpty || isScreenOpen()) return;
  if (!state.settings.loaded || effectiveSetting('ui.demoPrompt') === false) return;
  if (demo.status?.installed) return;
  const withDemo = !!demo.status?.poolEntries;
  demo.offered = true;
  openChoiceScreen({
    id: 'demo-prompt',
    title: 'NO GAMES YET',
    paragraphs: [
      'Lobby240p found no games. Choose the folder your games are in: a USB stick, another drive or any folder, with the system folders (nes, snes…) or a roms/ folder inside. Lobby240p plays them where they are and only reads them.',
      withDemo
        ? 'Or put them in games/roms/ (games/roms/readme.txt lists the folder names), or look around first: the demo library has fictional games on ten systems, with pictures and preview videos. Nothing is downloaded, and SETTINGS → LIBRARY DATA removes it again.'
        : 'Or put them in games/roms/ (games/roms/readme.txt lists the folder names), then reload this page.',
    ],
    choices: withDemo ? DEMO_PROMPT_CHOICES : DEMO_PROMPT_CHOICES.filter((choice) => choice.id !== 'try'),
    busyChoice: 'try',
    onChoice: (id) => {
      if (id === 'folder') {
        chooseGamesFolder();
        return;
      }
      if (id === 'try') {
        installDemo().catch((error) => console.error('Demo install failed:', error));
        return;
      }
      if (id === 'never') saveSettingChange({ level: 'global' }, 'ui.demoPrompt', false);
      closeScreen();
    },
  });
}

window.addEventListener('lobby:entered', () => {
  state.demo.entered = true;
  maybeOfferDemo();
});
