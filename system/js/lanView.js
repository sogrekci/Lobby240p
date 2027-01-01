// HOME NETWORK in SETTINGS and the LAN ON mark (1.3; the server side is
// lanListener.js and pairing.js): LAN ACCESS on or off, the code that pairs
// a device (with a QR code a phone's camera opens), and the paired devices.
// All of it only on the server's own computer; the server refuses it to a
// device anyway.

const LAN_POLL_MS = 1000;
const LAN_CONFIRM_MS = 4000;
const lan = {
  status: null, // GET /api/lan
  devices: [],
  readError: null,
  pairing: null, // the code shown: { code, expiresAt, triesLeft }
  message: null, // { title, text } in the banner
  confirm: null, // the device to remove: { id, until }
  failed: false,
  timer: null,
  asking: false,
};

const lanSectionShown = () => isScreenOpen('settings') && currentSettingsSection()?.id === 'network';
const lanWanted = () => effectiveSetting('server.lan') === true;
// What a device opens first: in plain HTTP, where a page explains the warning
// that its browser shows at the https:// address (warning.html).
const lanAddress = () => lan.status?.url?.replace(/^https:/, 'http:').replace(/\/$/, '') || null;

// ---------- the server's side ----------

function applyLanDevices({ devices = [], readError = null, pairing = null }) {
  const before = lan.pairing;
  const known = new Set(lan.devices.map((device) => device.id));
  lan.devices = devices;
  lan.readError = readError;
  lan.pairing = pairing;
  if (!before || pairing) return;
  // The code shown has ended: a device used it, or its time or tries are up.
  const paired = devices.find((device) => !known.has(device.id));
  lan.message = paired ? { title: 'PAIRED', text: `${paired.name} may play now.` }
    : { title: 'THE CODE HAS ENDED', text: 'Its time or its tries are up. SHOW CODE makes a new one.' };
}

const lanShownKey = () => JSON.stringify([lan.status, lan.devices, lan.readError, lan.pairing, lan.message, lan.failed]);

async function readLan() {
  const before = lanShownKey();
  try {
    const [status, devices] = await Promise.all(['/api/lan', '/api/devices'].map(async (url) => readJsonResponse(await fetch(url), 'Home network')));
    lan.failed = false;
    lan.status = status;
    if (!lan.asking) applyLanDevices(devices);
  } catch (error) {
    console.warn('The state of the home network is unavailable.', error);
    lan.failed = true;
  }
  if (!lanSectionShown()) return;
  // Drawn again only when something changed; the time left on its own.
  if (lanShownKey() !== before) refreshSettingsScreen();
  else {
    const left = document.getElementById('lan-left');
    if (left && lan.pairing) left.textContent = lanTimeLeft();
  }
}

// Reads while the section is shown. Leaving it takes the code away.
function followLan() {
  if (lan.timer) return;
  const tick = async () => {
    if (!lanSectionShown() || !lanWanted()) {
      lan.timer = null;
      lan.message = null;
      if (lan.pairing) void changeLan('DELETE', '/api/devices/pairing');
      return;
    }
    await readLan();
    lan.timer = setTimeout(tick, LAN_POLL_MS);
  };
  lan.timer = setTimeout(tick, 0);
}

async function changeLan(method, url) {
  if (lan.asking) return false;
  lan.asking = true;
  lan.message = null;
  let done = false;
  try {
    const response = await fetch(url, { method });
    const answer = await response.json();
    if (!response.ok) throw new Error(answer?.error || `HTTP ${response.status}`);
    lan.pairing = null; // taken away here: not a code that has ended
    applyLanDevices(answer);
    done = true;
  } catch (error) {
    console.error('Home network:', error);
    lan.message = { title: 'NOT DONE', text: `${error.message}.` };
  } finally {
    lan.asking = false;
  }
  refreshSettingsScreen();
  return done;
}

// ---------- rows ----------

function lanTimeLeft() {
  const seconds = Math.max(0, Math.ceil((lan.pairing.expiresAt - Date.now()) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} LEFT`;
}

function lanPairContent() {
  const { code } = lan.pairing;
  const box = screenNode('div', 'lan-pair');
  const picture = screenNode('img', 'lan-qr');
  picture.alt = 'QR code with the address and the code';
  picture.src = `data:image/svg+xml,${encodeURIComponent(LobbyQrCode.toSvg(`${lanAddress()}/#pair=${code}`))}`;
  const left = screenNode('div', 'lan-left', lanTimeLeft());
  left.id = 'lan-left';
  for (const node of [picture, screenNode('div', 'lan-code', `${code.slice(0, 3)} ${code.slice(3)}`), left,
    screenNode('p', 'es-screen-help', 'Point the camera of a phone or tablet at the picture. Or open this address there and type the code:'),
    screenNode('p', 'lan-url', lanAddress()),
    screenNode('p', 'es-screen-note', 'The device then shows how to pass its browser\'s warning.')]) box.appendChild(node);
  return box;
}

const lanKeysText = (act) => (gamepad) => `${gamepad ? 'A' : 'ENTER'} ${act} · ${gamepad ? 'B' : 'ESC'} BACK`;

function lanPairRow() {
  const shown = !!lan.pairing;
  return {
    type: 'action',
    label: 'PAIR A DEVICE',
    value: shown ? 'CANCEL' : 'SHOW CODE',
    help: shown ? '' : 'Shows a code for one device, good for 5 minutes. The device remembers it: it is asked only once.',
    content: shown ? lanPairContent : null,
    keysText: lanKeysText(shown ? 'CANCEL' : 'SHOW CODE'),
    run: () => changeLan(shown ? 'DELETE' : 'POST', '/api/devices/pairing'),
  };
}

const lanConfirming = (id) => lan.confirm?.id === id && lan.confirm.until > Date.now();

async function removeLanDevice(device) {
  if (!lanConfirming(device.id)) {
    lan.confirm = { id: device.id, until: Date.now() + LAN_CONFIRM_MS };
    refreshSettingsScreen();
    setTimeout(refreshSettingsScreen, LAN_CONFIRM_MS + 50);
    return;
  }
  lan.confirm = null;
  if (await changeLan('DELETE', `/api/devices?id=${encodeURIComponent(device.id)}`)) {
    lan.message = { title: 'REMOVED', text: `${device.name} has to be paired again to come back.` };
    refreshSettingsScreen();
  }
}

function lanDeviceRow(device, index) {
  const confirming = lanConfirming(device.id);
  return {
    type: 'action',
    label: device.name,
    value: confirming ? 'PRESS AGAIN' : 'REMOVE',
    className: index === 0 ? 'is-device-first' : 'is-device',
    facts: [['Paired', LobbySavesClient.formatSaveTime(device.pairedAt).slice(0, 10)]],
    help: confirming ? 'Press ENTER again to remove it.' : 'REMOVE: it has to be paired again to come back. Its saves and plays stay.',
    tone: confirming ? 'warn' : null,
    keysText: lanKeysText('REMOVE'),
    run: () => removeLanDevice(device),
  };
}

function lanRows() {
  const rows = [{ type: 'setting', definition: LobbySettingsSchema.getDefinition('server.lan') }];
  if (!lanWanted()) return rows;
  if (state.settingsScreen?.section === 'network') followLan();
  if (lanAddress() && !lan.readError) rows.push(lanPairRow());
  return [...rows, ...lan.devices.map(lanDeviceRow)];
}

function lanBanner() {
  if (!lanWanted()) return { title: 'PLAY ON OTHER DEVICES', text: 'A tablet, a phone or another computer at home opens Lobby240p in its browser.' };
  if (lan.message) return lan.message;
  if (lan.failed) return { title: 'NOT READ', text: 'The state of the home network could not be read. Check the server.' };
  if (lan.readError) return { title: 'NO DEVICE GETS IN', text: 'settings/devices.json cannot be read. Fix or remove the file.' };
  if (!lan.status) return { title: 'HOME NETWORK', text: 'Reading…' };
  const address = lanAddress();
  if (address) return { title: `ON: ${address.replace('http://', '')}`, text: lan.devices.length ? `${lan.devices.length} ${lan.devices.length === 1 ? 'device' : 'devices'} may play.` : 'No device is paired yet.' };
  if (lan.status.error === 'no-network') return { title: 'NO HOME NETWORK', text: 'This computer is not on one now. Lobby240p looks again by itself.' };
  if (lan.status.error) return { title: 'NOT REACHABLE', text: lan.status.error === 'port-in-use' ? 'Another program uses the port on this address. Lobby240p tries again by itself.' : 'The address cannot be used. Lobby240p tries again by itself.' };
  return { title: 'HOME NETWORK', text: 'Starting…' };
}

// Esc / B takes the code away first.
function lanBack() {
  if (!lan.pairing) return false;
  void changeLan('DELETE', '/api/devices/pairing');
  return true;
}

// LAN ACCESS in the detail column, around the setting's help.
function lanAddressNodes() {
  if (!lanWanted() || !lanAddress()) return [];
  return [screenNode('p', 'es-screen-help', 'Open this address on the other device, in the same network:'), screenNode('p', 'lan-url', lanAddress())];
}

function lanNoteNodes() {
  return [
    screenNode('p', 'es-screen-note', 'Devices browse your library, play, save and change Favorites. Settings, collections and deleting stay on this computer.'),
    screenNode('p', 'es-screen-note is-warn', 'It stays on until you switch it off, also after a restart and on another network.'),
    screenNode('p', 'es-screen-note', 'Each device warns once that the connection is not private: Lobby240p makes its own certificate, which no company vouches for.'),
  ];
}

// ---------- the mark ----------

// LAN ON at the top right of every screen while the setting is on. Not over a
// game, which has its own buttons there; its pause menu shows it.
function refreshLanMark() {
  const mark = document.getElementById('lan-mark');
  if (!mark) return;
  const on = isOwnersPage() && state.settings.entries.some((entry) => entry.key === 'server.lan' && entry.value === true);
  const hidden = !on || (isInlinePlayerActive() && !playerSession.dialogOpen);
  if (mark.hidden !== hidden) mark.hidden = hidden;
}

function openLanSection() {
  if (isLauncherInputBlocked() || isInlinePlayerActive()) return;
  if (state.settingsScreen) selectSettingsLevel('global');
  void openSettingsScreen({ section: 'network' });
}

document.getElementById('lan-mark')?.addEventListener('click', openLanSection);
