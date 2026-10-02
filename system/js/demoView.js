// The demo library (Phase 7.4b; the server side is system/demoLibrary.js):
// fictional games on ten systems, for looking around Lobby240p before adding
// games of your own. An empty library offers it once the user enters (TRY
// THE DEMO / NOT NOW / NEVER ASK; NEVER ASK turns ui.demoPrompt off), and
// SETTINGS → LIBRARY DATA → DEMO LIBRARY installs or removes it. Removing it
// also forgets the demo games' plays, Favorites and collection entries; their
// paths all start with /games/demo/.

const DEMO_ROM_PREFIX = '/games/demo/';
const DEMO_REMOVE_CONFIRM_MS = 4000;
const DEMO_PROMPT_CHOICES = Object.freeze([
  Object.freeze({ id: 'try', label: 'TRY THE DEMO' }),
  Object.freeze({ id: 'later', label: 'NOT NOW' }),
  Object.freeze({ id: 'never', label: 'NEVER ASK' }),
]);

function isDemoRomPath(romPath) {
  return typeof romPath === 'string' && romPath.startsWith(DEMO_ROM_PREFIX);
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
  state.demo.confirmRemoveUntil = 0;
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

async function installDemo() {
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

async function removeDemo() {
  if (!await changeDemo('remove')) return false;
  // Before init(): state.detectedSystems still names the demo systems.
  await forgetDemoRecords();
  if (isScreenOpen()) closeScreen();
  await init();
  showStatus('DEMO LIBRARY REMOVED.', { scope: 'demo', transient: true });
  return true;
}

// REMOVE needs a second ENTER within DEMO_REMOVE_CONFIRM_MS.
function demoRemoveConfirming() {
  return state.demo.confirmRemoveUntil > Date.now();
}

function requestDemoRemoval() {
  if (state.demo.busy) return;
  if (!demoRemoveConfirming()) {
    state.demo.confirmRemoveUntil = Date.now() + DEMO_REMOVE_CONFIRM_MS;
    refreshActiveScreen();
    setTimeout(() => {
      if (!demoRemoveConfirming()) refreshActiveScreen();
    }, DEMO_REMOVE_CONFIRM_MS + 50);
    return;
  }
  removeDemo().catch((error) => console.error('Demo removal failed:', error));
}

// The DEMO LIBRARY row of SETTINGS → LIBRARY DATA (none while the server's
// status is unknown).
function demoLibraryRows() {
  const status = state.demo.status;
  if (!status) return [];
  if (!status.installed && !status.poolEntries) return [];
  const confirming = status.installed && demoRemoveConfirming();
  const hidden = status.installed ? demoSystemsHidden().length : 0;
  let help;
  if (state.demo.busy) help = 'Working…';
  else if (confirming) help = 'Press ENTER again to remove the demo library.';
  else if (status.installed) {
    help = `Installed in runtime/demo/: ${demoSystemCount(status)} systems of fictional games${hidden ? ` (${hidden} hidden by your own games)` : ''}. Removing it deletes runtime/demo/ and forgets the demo games' plays, Favorites and collection entries.`;
  } else {
    help = 'Install fictional games on ten systems, with pictures and preview videos, into runtime/demo/ to look around Lobby240p. Nothing is downloaded. The games cannot be played, and a system with games of your own hides its demo.';
  }
  return [{
    type: 'action',
    label: 'DEMO LIBRARY',
    value: state.demo.busy ? 'WORKING' : !status.installed ? 'INSTALL' : confirming ? 'PRESS AGAIN' : 'REMOVE',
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
      ? 'YOU HAVE GAMES OF YOUR OWN NOW: SETTINGS → LIBRARY DATA → DEMO LIBRARY REMOVES THE DEMO.'
      : 'SETTINGS → LIBRARY DATA → DEMO LIBRARY REMOVES IT.',
  ]);
}

// ---------- the empty library's question (a screen) ----------

// Asked once per page, after the splash, when the library is empty, the
// demo can be installed and ui.demoPrompt is on.
function maybeOfferDemo() {
  const demo = state.demo;
  if (demo.offered || !demo.entered || !demo.libraryEmpty || isScreenOpen()) return;
  if (!state.settings.loaded || effectiveSetting('ui.demoPrompt') === false) return;
  if (!demo.status || demo.status.installed || !demo.status.poolEntries) return;
  demo.offered = true;
  openDemoPrompt();
}

function openDemoPrompt() {
  const prompt = { choice: 0 };
  state.demoPrompt = prompt;
  const move = (delta) => {
    prompt.choice = (prompt.choice + delta + DEMO_PROMPT_CHOICES.length) % DEMO_PROMPT_CHOICES.length;
    renderDemoPrompt();
  };
  openScreen({
    id: 'demo-prompt',
    commands: {
      up: () => move(-1),
      down: () => move(1),
      left: () => move(-1),
      right: () => move(1),
      primary: () => runDemoChoice(DEMO_PROMPT_CHOICES[prompt.choice].id),
      back: closeScreen,
    },
    refresh: renderDemoPrompt,
    onClose: () => {
      state.demoPrompt = null;
    },
  });
  renderDemoPrompt();
}

function runDemoChoice(id) {
  if (state.demo.busy) return;
  if (id === 'try') {
    installDemo().catch((error) => console.error('Demo install failed:', error));
    return;
  }
  if (id === 'never') saveSettingChange({ level: 'global' }, 'ui.demoPrompt', false);
  closeScreen();
}

function renderDemoPrompt() {
  const prompt = state.demoPrompt;
  if (!prompt || !isScreenOpen('demo-prompt')) return;
  const head = screenNode('div', 'es-screen-head');
  head.appendChild(screenNode('h2', 'es-screen-title', 'NO GAMES YET'));
  const body = screenNode('div', 'es-screen-report es-demo-prompt');
  body.appendChild(screenNode('p', 'es-screen-help',
    'Lobby240p found no games. Put each system\'s games in its own folder in games/roms/ (games/roms/readme.txt lists the folder names), then reload this page.'));
  body.appendChild(screenNode('p', 'es-screen-help',
    'Or look around first: the demo library has fictional games on ten systems, with pictures and preview videos. Nothing is downloaded, and SETTINGS → LIBRARY DATA removes it again.'));
  const choices = screenNode('div', 'es-demo-choices');
  choices.setAttribute('role', 'listbox');
  choices.setAttribute('aria-label', 'Try the demo library?');
  DEMO_PROMPT_CHOICES.forEach((choice, index) => {
    const active = index === prompt.choice;
    const button = screenNode('button', 'es-demo-choice', state.demo.busy && choice.id === 'try' ? 'INSTALLING…' : choice.label);
    button.classList.toggle('active', active);
    button.type = 'button';
    button.tabIndex = -1;
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.addEventListener('click', () => {
      prompt.choice = index;
      runDemoChoice(choice.id);
    });
    choices.appendChild(button);
  });
  body.appendChild(choices);
  const gamepad = currentInputDevice() === 'gamepad';
  const foot = screenNode('p', 'es-screen-keys', gamepad ? 'D-PAD CHOOSE · A CONFIRM · B NOT NOW' : '↑ ↓ CHOOSE · ENTER CONFIRM · ESC NOT NOW');
  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', 'No games yet');
  el.screen.replaceChildren(head, body, foot);
}

window.addEventListener('lobby:entered', () => {
  state.demo.entered = true;
  maybeOfferDemo();
});
