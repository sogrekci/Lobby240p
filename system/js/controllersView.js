// What the computer shows of the phones that are controllers (1.3b):
// CONTROLLERS in the pause menu, a panel over the paused game with the QR
// code and the players, and a notice when a phone joins or drops. The session
// itself is in controllers.js.
//
//   ↑↓←→  choose a button    Enter / A / click  press it    Esc / B  the menu

const CONTROLLERS_NOTICE_MS = 3500;
const CONTROLLERS_LIGHT_MS = 400;
const CONTROLLERS_LOOK_MS = 1000;
const controllersView = {
  buttons: [],
  switching: false, // LAN access is being switched on
  failed: false,
  lookTimer: null,
  noticeTimer: null,
  lit: new Map(), // player → the timer that puts its light out
};

const isControllersOpen = () => playerSession.active && playerSession.dialogMode === 'controllers';
const phoneName = (name) => String(name || '').split(',')[0] || 'Phone';

// Only on the server's computer, for a game that takes several players.
const controllersAvailable = () => isOwnersPage() && !!controllers.layout && !!playerPhones();

function renderControllersButton(mode = playerSession.dialogMode) {
  el.playerDialogControllers.hidden = mode !== 'menu' || !controllersAvailable();
}

// ---------- the panel ----------

function openControllersPanel() {
  if (playerSession.dialogMode !== 'menu' || !controllersAvailable()) return;
  // Where the menu comes back to, also after a click.
  controllersView.menuRow = pauseMenuRows().findIndex(([button]) => button === el.playerDialogControllers);
  playerSession.dialogMode = 'controllers';
  playerSession.dialogRow = 0;
  controllersView.failed = false;
  el.playerDialog.classList.add('choosing-controllers');
  syncControllers();
  void lookAtControllers();
  renderControllersPanel();
}

function closeControllersPanel() {
  clearTimeout(controllersView.lookTimer);
  playerSession.dialogMode = 'menu';
  el.playerDialog.classList.remove('choosing-controllers');
  el.playerControllers.replaceChildren();
  controllersView.buttons = [];
  playerSession.dialogRow = Math.max(0, controllersView.menuRow);
  syncControllers();
  updatePlayerDialogSelection();
}

function backToGame() {
  closeControllersPanel();
  closePlayerDialog();
}

// Asks where the home network reaches this computer until there is a session.
async function lookAtControllers() {
  clearTimeout(controllersView.lookTimer);
  if (!isControllersOpen() || !lanWanted()) return;
  try {
    lan.status = await readJsonResponse(await fetch('/api/lan'), 'Home network');
    lan.failed = false;
  } catch (error) {
    lan.failed = true;
  }
  if (!isControllersOpen()) return;
  if (lanAddress() && !controllers.code && !controllers.opening) openControllers();
  renderControllersPanel();
  controllersView.lookTimer = setTimeout(lookAtControllers, CONTROLLERS_LOOK_MS);
}

async function switchOnLan() {
  if (controllersView.switching) return;
  controllersView.switching = true;
  renderControllersPanel();
  const saved = await saveSettingChange({ level: 'global', systemId: null, gamePath: null }, 'server.lan', true);
  controllersView.switching = false;
  controllersView.failed = !saved;
  if (!isControllersOpen()) return;
  renderControllersPanel();
  void lookAtControllers();
}

function controllersSlot(player) {
  const pad = controllers.pads.find((entry) => entry.player === player);
  const here = !pad && (player === 1 || controllers.local.includes(player));
  const row = screenNode('div', `es-player-slot p${player}${pad || here ? '' : ' is-free'}`);
  row.appendChild(screenNode('b', '', `P${player}`));
  row.appendChild(screenNode('span', '', pad ? phoneName(pad.name) : here ? 'THIS COMPUTER' : 'FREE'));
  if (pad && !pad.connected) row.appendChild(screenNode('em', '', 'CONNECTION LOST'));
  if (pad) row.appendChild(screenNode('i', controllersView.lit.has(player) ? 'lit' : ''));
  return row;
}

// Why there is no code to show.
function controllersText() {
  if (controllersView.failed) return 'The setting could not be saved. Check the settings/ folder.';
  if (!lanWanted()) return 'Phones at home join with a QR code and play along. For this, LAN ACCESS has to be on: it lets devices on your home network reach Lobby240p, and stays on until you switch it off in SETTINGS.';
  if (lan.failed) return 'The state of the home network could not be read. Check the server.';
  if (lan.status?.error === 'no-network') return 'This computer is not on a home network now. Lobby240p looks again by itself.';
  if (lan.status?.error) return 'The address in the home network cannot be used. Lobby240p tries again by itself.';
  return 'Starting…';
}

function renderControllersPanel() {
  if (!isControllersOpen()) return;
  const box = el.playerControllers;
  const address = lanAddress();
  const nodes = [screenNode('h2', '', 'CONTROLLERS')];
  const acts = screenNode('div', 'es-player-controllers-acts');
  controllersView.buttons = [];
  const act = (text, run) => {
    const button = screenNode('button', 'es-player-dialog-button', text);
    button.type = 'button';
    button.tabIndex = -1;
    button.addEventListener('click', run);
    controllersView.buttons.push(button);
    acts.appendChild(button);
  };
  const open = !!(lanWanted() && address && controllers.code);
  if (open) {
    const { code } = controllers;
    const join = screenNode('div', 'es-player-controllers-join');
    const picture = screenNode('img');
    picture.alt = 'QR code with the address and the code';
    picture.src = `data:image/svg+xml,${encodeURIComponent(LobbyQrCode.toSvg(`${address}/pad#${code}`))}`;
    const how = screenNode('p', 'es-player-controllers-text', 'Point a phone\'s camera at the picture, or open ');
    how.appendChild(screenNode('strong', '', `${address.replace('http://', '')}/pad`));
    for (const node of [picture, screenNode('div', 'es-player-controllers-code', `${code.slice(0, 3)} ${code.slice(3)}`), how]) join.appendChild(node);
    const slots = screenNode('div', 'es-player-slots');
    for (const player of [1, 2, 3, 4]) slots.appendChild(controllersSlot(player));
    nodes.push(join, slots);
    act('BACK TO THE GAME', backToGame);
    act('CLOSE FOR PHONES', () => { closeControllers(); backToGame(); });
  } else {
    nodes.push(screenNode('p', 'es-player-controllers-text', controllersText()));
    if (!lanWanted()) act(controllersView.switching ? 'SWITCHING ON…' : 'SWITCH ON LAN ACCESS', () => { void switchOnLan(); });
    act('BACK', closeControllersPanel);
  }
  box.classList.toggle('is-open', open);
  box.replaceChildren(...nodes, acts);
  updatePlayerDialogSelection();
}

// ---------- what the phones do ----------

function lightController(player) {
  clearTimeout(controllersView.lit.get(player));
  controllersView.lit.set(player, setTimeout(() => {
    controllersView.lit.delete(player);
    renderControllersPanel();
  }, CONTROLLERS_LIGHT_MS));
  renderControllersPanel();
}

function showControllersNotice(text, good) {
  el.playerNotice.textContent = text;
  el.playerNotice.classList.toggle('is-bad', !good);
  el.playerNotice.classList.add('visible');
  clearTimeout(controllersView.noticeTimer);
  controllersView.noticeTimer = setTimeout(hideControllersNotice, CONTROLLERS_NOTICE_MS);
}

function hideControllersNotice() {
  clearTimeout(controllersView.noticeTimer);
  el.playerNotice.classList.remove('visible');
}

// before, after: the phones as the server lists them. Over the game only: the
// panel has its list.
function controllersChanged(before, after) {
  renderControllersPanel();
  if (!playerSession.active || isControllersOpen()) return;
  const was = new Map(before.map((pad) => [pad.id, pad]));
  for (const pad of after) {
    const old = was.get(pad.id);
    was.delete(pad.id);
    if (!pad.player) continue;
    if (!old && pad.connected) showControllersNotice(`PLAYER ${pad.player} JOINED: ${phoneName(pad.name)}`, true);
    else if (old && old.connected && !pad.connected) showControllersNotice(`PLAYER ${pad.player} LOST THE CONNECTION`, false);
    else if (old && !old.connected && pad.connected) showControllersNotice(`PLAYER ${pad.player} IS BACK`, true);
  }
  for (const pad of was.values()) if (pad.connected && pad.player) showControllersNotice(`PLAYER ${pad.player} LEFT`, false);
}

el.playerDialogControllers.addEventListener('click', openControllersPanel);
