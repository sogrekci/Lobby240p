// Phones as controllers of the game that runs here (1.3b; the server's side is
// controllerSession.js, its messages are described there). This page is the
// session's host: it says which game runs and which players the computer's own
// pads have, and gives what the phones press to the game. The session outlives
// a game, and a reload of this page (the tab remembers that it has one).

const CONTROLLERS_KEY = 'lobby240p.controllers';
const CONTROLLERS_RETRY_MS = 2000;
const CONTROLLERS_PADS_MS = 500;
const controllers = {
  socket: null,
  wanted: false, // a session is open, or asked for
  opening: false, // asked for and not answered yet
  code: null,
  pads: [], // { name, player, connected }
  layout: null, // the running game's buttons (touchPad.js), null without a game
  retryTimer: null,
  padsTimer: null,
  local: [], // the players of the computer's own pads
  sentLocal: null,
  sentGame: null,
};

function rememberControllers(on) {
  controllers.wanted = on;
  try {
    if (on) window.sessionStorage.setItem(CONTROLLERS_KEY, '1');
    else window.sessionStorage.removeItem(CONTROLLERS_KEY);
  } catch (error) {
    // Without it a reload ends the session.
  }
}

function sendToControllers(message) {
  if (controllers.socket?.readyState !== 1) return false;
  controllers.socket.send(JSON.stringify(message));
  return true;
}

// ---------- the session ----------

function openControllers() {
  rememberControllers(true);
  controllers.opening = true;
  if (!sendToControllers({ type: 'open' })) connectControllers();
}

function closeControllers() {
  sendToControllers({ type: 'close' });
  endControllers();
}

// The session is over here: closed, refused, or another tab's.
function endControllers() {
  rememberControllers(false);
  controllers.opening = false;
  clearTimeout(controllers.retryTimer);
  clearInterval(controllers.padsTimer);
  controllers.padsTimer = null;
  const { socket } = controllers;
  controllers.socket = null;
  socket?.close();
  Object.assign(controllers, { code: null, pads: [], sentLocal: null, sentGame: null });
  reserveControllerPlayers();
  renderControllersPanel();
}

function connectControllers() {
  clearTimeout(controllers.retryTimer);
  if (controllers.socket || typeof window.WebSocket !== 'function') return;
  const socket = new window.WebSocket(`ws://${window.location.host}/api/controllers`);
  controllers.socket = socket;
  socket.onopen = () => {
    if (controllers.socket !== socket) return;
    controllers.sentLocal = null;
    controllers.sentGame = null;
    if (controllers.opening) sendToControllers({ type: 'open' });
    clearInterval(controllers.padsTimer);
    controllers.padsTimer = setInterval(syncControllers, CONTROLLERS_PADS_MS);
    syncControllers();
  };
  socket.onmessage = (event) => {
    if (controllers.socket === socket) onControllersMessage(JSON.parse(event.data));
  };
  // The server restarted, or the computer slept.
  socket.onclose = () => {
    if (controllers.socket !== socket) return;
    controllers.socket = null;
    clearInterval(controllers.padsTimer);
    releaseControllers();
    if (controllers.wanted) controllers.retryTimer = setTimeout(connectControllers, CONTROLLERS_RETRY_MS);
  };
}

function onControllersMessage(message) {
  if (Array.isArray(message)) {
    playerPhones()?.pressFor(...message);
    return;
  }
  if (message.type === 'replaced') endControllers();
  if (message.type === 'press') lightController(message.player);
  if (message.type === 'pause') requestPlayerExit();
  if (message.type === 'resume' && playerSession.dialogMode === 'menu') closePlayerDialog();
  if (message.type !== 'state') return;
  if (!message.open) {
    // The state before the answer to "open" comes first.
    if (controllers.opening && !message.refused) return;
    endControllers();
    return;
  }
  controllers.opening = false;
  controllers.code = message.code;
  const before = controllers.pads;
  controllers.pads = message.pads;
  reserveControllerPlayers();
  syncControllers();
  controllersChanged(before, message.pads);
}

// ---------- the game ----------

// The running game's adapter when it takes the input of several players.
function playerPhones() {
  try {
    const adapter = playerSession.iframe?.contentWindow?.LobbyPlayerSaves?.adapter;
    return adapter?.capabilities?.().players ? adapter : null;
  } catch (error) {
    return null;
  }
}

// A player a phone has is not given to a pad that connects.
function reserveControllerPlayers() {
  playerPhones()?.reservePlayers?.(controllers.pads.map((pad) => pad.player).filter(Boolean));
}

function releaseControllers() {
  playerPhones()?.releasePlayers?.();
}

// Tells the server what changed: the game, whether it stands still, and the
// players of the computer's own pads.
function syncControllers() {
  const adapter = controllers.layout ? playerPhones() : null;
  const game = { type: 'game', layout: adapter ? controllers.layout : null, paused: playerSession.dialogOpen, ...(isControllersOpen() && { trying: true }) };
  const local = { type: 'local', players: adapter?.padPlayers?.() || [] };
  if (String(controllers.local) !== String(local.players)) {
    controllers.local = local.players;
    renderControllersPanel();
  }
  for (const [key, message] of [['sentLocal', local], ['sentGame', game]]) {
    const text = JSON.stringify(message);
    if (controllers[key] !== text && sendToControllers(message)) controllers[key] = text;
  }
}

// From playerHost.js. Before the page gives its pads their players.
function controllersGameStarted(layout) {
  controllers.layout = layout;
  reserveControllerPlayers();
  syncControllers();
  // The menu was opened while the game loaded.
  if (playerSession.dialogMode === 'menu') {
    renderControllersButton();
    updatePlayerDialogSelection();
  }
}

function controllersGameEnded() {
  controllers.layout = null;
  hideControllersNotice();
  syncControllers();
}

try {
  if (window.sessionStorage.getItem(CONTROLLERS_KEY)) {
    controllers.wanted = true;
    connectControllers();
  }
} catch (error) {
  // No storage: no session to go on with.
}
