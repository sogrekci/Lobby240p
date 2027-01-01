// The launcher on a paired device (1.3, LAN access): what is different when
// this page is not on the server's own computer.
//
// The server refuses a device everything accessPolicy.js does not list; here
// the launcher leaves it out, so nothing on the screen ends in a refusal. The
// other files ask isDevicePage() and the functions below.
//
// A device has settings of its own: what is changed on it stays in its
// browser (localStorage) and is laid over the computer's settings, which are
// not touched. Where it is in the library stays with it too.

// The page is at another address than the server's own computer uses. The
// computer's browser at its home address is a device as well: the server
// treats it as one.
function isOwnersPage() {
  const host = window.location?.hostname;
  return !host || host === '127.0.0.1' || host === 'localhost';
}

function isDevicePage() {
  return !isOwnersPage();
}

// The end of a message that sends the owner to a part of SETTINGS a device
// does not have.
function whereToFix(ownersText) {
  return isDevicePage() ? 'IT CAN BE PUT RIGHT ON THE COMPUTER.' : ownersText;
}

// ---------- removed from the devices ----------

// The server answers 401 once the device was removed: the page loaded again
// is the one that pairs it. Not under a running game; the first answer after
// it does it.
function noteDeviceAnswer(response) {
  if (response?.status === 401 && isDevicePage() && !state.playerOpen) window.location.reload();
  return response;
}

// ---------- the device's own settings ----------

const DEVICE_SETTINGS_KEY = 'lobby240p_device_settings';
const DEVICE_SELECTION_KEY = 'lobby240p_device_selection';

// What belongs to the computer: its folders, its network, its EmulatorJS and
// how many saves it keeps.
const COMPUTER_SECTIONS = new Set(['cheats', 'emulatorjs', 'library-folders', 'library-data', 'network', 'library-health', 'games-not-found', 'about']);
const COMPUTER_SETTINGS = new Set(['saves.keepStates']);

const deviceSettings = {
  changes: null, // [{ scope, key, value }], null before they are read; value null: as if the computer had none there
  computers: [], // the computer's entries
};

function readDeviceStorage(key) {
  try {
    return JSON.parse(window.localStorage?.getItem(key) ?? 'null');
  } catch (error) {
    return null;
  }
}

// False when the browser keeps nothing (a private window): the change then
// lasts until the page is closed.
function writeDeviceStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    return false;
  }
}

// Whether a device may have a setting of its own. cheats.version is no row of
// SETTINGS: it is chosen in the pause menu.
function isDeviceSetting(key) {
  if (key === 'cheats.version') return true;
  const definition = LobbySettingsSchema.getDefinition(key);
  return !!definition && !COMPUTER_SECTIONS.has(definition.category) && !COMPUTER_SETTINGS.has(key);
}

function deviceChanges() {
  if (!deviceSettings.changes) {
    const stored = readDeviceStorage(DEVICE_SETTINGS_KEY);
    deviceSettings.changes = (Array.isArray(stored) ? stored : []).filter((change) => (
      LobbySettingsSchema.validateChange(change).ok && isDeviceSetting(change.key)
    )).map(({ level, systemId, gamePath, key, value }) => ({
      scope: { level, systemId: systemId ?? null, gamePath: gamePath ?? null }, key, value,
    }));
  }
  return deviceSettings.changes;
}

const sameDeviceEntry = (a, b) => a.key === b.key && sameSettingsScope(a.scope, b.scope);

// The settings in effect: the computer's entries under the device's.
function withDeviceSettings(entries) {
  deviceSettings.computers = entries;
  const changes = deviceChanges();
  return [
    ...entries.filter((entry) => !changes.some((change) => sameDeviceEntry(change, entry))),
    ...changes.filter((change) => change.value !== null),
  ];
}

// What the computer has at a scope; null: nothing. At the global level
// nothing means the default.
function computersValue(scope, key) {
  const entry = deviceSettings.computers.filter((candidate) => sameDeviceEntry(candidate, { scope, key })).pop();
  if (entry) return entry.value;
  return scope.level === 'global' ? LobbySettingsSchema.getDefinition(key).default : null;
}

function storeDeviceChanges(changes) {
  deviceSettings.changes = changes;
  state.settings.entries = withDeviceSettings(deviceSettings.computers);
  const kept = writeDeviceStorage(DEVICE_SETTINGS_KEY, changes.map(({ scope, key, value }) => ({ ...scope, key, value })));
  if (!kept) showStatus('THIS BROWSER KEEPS NOTHING — THE CHANGE LASTS UNTIL THE PAGE IS CLOSED.', { scope: 'settings', transient: true });
}

// saveSettingChange on a device. Back at the computer's value, the setting
// follows the computer again.
function saveDeviceSetting(scope, key, value) {
  if (!isDeviceSetting(key)) return Promise.resolve(false);
  const change = { scope, key, value };
  const others = deviceChanges().filter((entry) => !sameDeviceEntry(entry, change));
  storeDeviceChanges(value === computersValue(scope, key) ? others : [...others, change]);
  afterSettingsChanged(key);
  return Promise.resolve(true);
}

function deviceChangesAt(scope) {
  return deviceChanges().filter((change) => scope.level === 'global' || sameSettingsScope(change.scope, scope));
}

// AS ON THE COMPUTER, in the place of RESET: globally every change goes, else
// those of the system or the game.
function forgetDeviceSettings(scope) {
  const gone = deviceChangesAt(scope);
  storeDeviceChanges(deviceChanges().filter((change) => !gone.includes(change)));
}

const DEVICE_RESET_TEXTS = Object.freeze({
  global: { help: 'Forget every setting changed on this device. The computer\'s settings are not touched.', done: 'EVERY SETTING IS AS ON THE COMPUTER AGAIN.' },
  system: { help: 'Forget what was changed on this device for this system. Its games keep what was changed for them.', done: 'THIS SYSTEM\'S SETTINGS ARE AS ON THE COMPUTER AGAIN.' },
  game: { help: 'Forget what was changed on this device for this game.', done: 'THIS GAME\'S SETTINGS ARE AS ON THE COMPUTER AGAIN.' },
});

function deviceSettingSourceText(definition, scope) {
  return deviceChanges().some((change) => sameDeviceEntry(change, { scope, key: definition.key }))
    ? 'Changed on this device.' : 'As on the computer.';
}

function deviceSettingsBanner() {
  const count = deviceChanges().length;
  return {
    title: 'ONLY ON THIS DEVICE',
    text: count ? `${countOf(count, 'setting', 'settings')} changed here; the rest as on the computer.`
      : 'Everything is as on the computer until you change it here.',
  };
}

// ---------- where the device is in the library ----------

// The computer's last selection is where a new device starts.
function withDeviceSelection(libraryState) {
  const selection = readDeviceStorage(DEVICE_SELECTION_KEY);
  if (!selection) return libraryState;
  return LobbyLibraryState.normalizeStoredState({ ...LobbyLibraryState.mergeStates(libraryState, null), selection }) || libraryState;
}

// text: the library state as libraryState.js just wrote it.
function keepDeviceSelection(text) {
  const { selection } = JSON.parse(text);
  if (selection) writeDeviceStorage(DEVICE_SELECTION_KEY, selection);
}

// ---------- games that need the computer ----------

// EmulatorJS's cores that only run with threads. A browser gives a page
// threads on a secure connection or on its own computer only.
const THREADED_CORES = new Set(['ppsspp', 'dosbox_pure']);
const THREADED_SYSTEMS = new Set(['psp', 'dos']);

function lacksThreads() {
  return isDevicePage() && window.isSecureContext !== true;
}

function needsTheComputer({ ejsSystem, core }) {
  if (!lacksThreads()) return false;
  return core ? THREADED_CORES.has(core) : core === undefined && THREADED_SYSTEMS.has(ejsSystem);
}

// PLAY of such a game says so, and a message why, once per selected game.
// blocked: resolveLaunchRuntime's reason, or null for every other game.
let explainedGame = null;

function showNeedsComputer(blocked) {
  if (!blocked) {
    if (!explainedGame) return;
    explainedGame = null;
    el.playBtn.classList.remove('needs-computer');
    el.playBtn.textContent = PLAY_BUTTON_LABEL;
    hideStatus('needs-computer');
    return;
  }
  el.playBtn.classList.add('needs-computer');
  el.playBtn.textContent = 'PLAYS ONLY ON THE COMPUTER';
  el.runtimeBadge.hidden = true;
  if (explainedGame === state.activeGame) return;
  explainedGame = state.activeGame;
  showStatus(blocked.message, { scope: 'needs-computer' });
}
