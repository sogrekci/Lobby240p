// In-page player host. Runs player.html in a same-origin iframe inside the
// launcher: in place of the game panel (layout "panel") or filling the window
// (layout "scene"), inside a CRT TV, arcade cabinet or no frame.
//
// Exit paths: the ✕ button (shown on mouse movement), holding Escape, or
// holding Select+Start on a standard gamepad for EXIT_HOLD_MS. Each opens the
// EXIT / CANCEL dialog (skipped with player.confirmExit=false, which its
// DON'T ASK AGAIN toggle saves); exiting removes the iframe, which tears EmulatorJS
// down, and resumes the launcher. Because the iframe is same-origin, the host
// listens to keys inside it; the game still receives every key except while
// the dialog is open.

const EXIT_HOLD_MS = 1500;
const PLAYER_CONTROLS_MS = 2500;
const PLAYER_HINT_MS = 4000;
const MIN_COUNTED_PLAY_MS = 3000;
const GAMEPAD_SELECT = 8;
const GAMEPAD_START = 9;

const playerSession = {
  active: false,
  iframe: null,
  systemId: null,
  romPath: null,
  openedAt: 0,
  startedAt: 0,
  escapeTimer: null,
  padHoldSince: null,
  padPrevious: [],
  padFrame: null,
  dialogOpen: false,
  dialogIndex: 0,
  controlsTimer: null,
  hintTimer: null,
};

// Events from player.js inside the iframe (same origin, direct call).
window.LobbyPlayerHost = Object.freeze({
  onPlayerEvent(event) {
    if (!playerSession.active) return;
    if (event === 'started' && !playerSession.startedAt) playerSession.startedAt = Date.now();
    if (event === 'started' || event === 'press-start') focusPlayerFrame();
  },
});

function isInlinePlayerActive() {
  return playerSession.active;
}

function focusPlayerFrame() {
  try {
    playerSession.iframe?.contentWindow?.focus();
  } catch (error) {
    // The frame may be gone already.
  }
}

// The one controlled exception to "documented EmulatorJS options only"
// (TODO.md, Phase 5 decision 6): EmulatorJS's internal gameManager state
// functions. Checked at run time; null means the features built on it
// (SAVE & EXIT, autosave, in-game loading) stay hidden.
function playerEmulatorAdapter() {
  let manager;
  try {
    manager = playerSession.iframe?.contentWindow?.EJS_emulator?.gameManager;
  } catch (error) {
    return null;
  }
  if (!manager || typeof manager.getState !== 'function' || typeof manager.loadState !== 'function') return null;
  return Object.freeze({
    getState: () => manager.getState(),
    loadState: (data) => manager.loadState(data),
  });
}

function showPlayerControls() {
  if (!playerSession.active) return;
  el.player.classList.add('show-controls');
  clearTimeout(playerSession.controlsTimer);
  playerSession.controlsTimer = setTimeout(() => el.player.classList.remove('show-controls'), PLAYER_CONTROLS_MS);
}

function openInlinePlayer(url, { systemId, romPath, layout = 'panel', frame = 'crt-tv', fullscreen = false }) {
  if (playerSession.active) closeInlinePlayer();

  el.player.dataset.layout = layout === 'scene' ? 'scene' : 'panel';
  el.player.dataset.frame = ['crt-tv', 'arcade', 'none'].includes(frame) ? frame : 'crt-tv';
  el.main.classList.add('is-playing');
  el.main.classList.toggle('is-scene', layout === 'scene');

  const iframe = document.createElement('iframe');
  iframe.title = 'Game';
  iframe.setAttribute('allow', 'fullscreen; gamepad; autoplay; screen-wake-lock');
  iframe.addEventListener('load', () => attachPlayerFrameListeners(iframe));
  iframe.src = url;
  el.playerScreen.replaceChildren(iframe);

  Object.assign(playerSession, {
    active: true,
    iframe,
    systemId,
    romPath,
    openedAt: Date.now(),
    startedAt: 0,
    padHoldSince: null,
    padPrevious: [],
    dialogOpen: false,
  });

  // The Fullscreen API works when PLAY was a click or key press; a
  // gamepad-triggered launch falls back to filling the window.
  if (fullscreen) enterPlayerFullscreen();

  // The help bar lists the exit keys already; the in-frame hint is for users
  // who turned it off.
  el.playerHint.classList.toggle('visible', !helpBarEnabled());
  clearTimeout(playerSession.hintTimer);
  playerSession.hintTimer = setTimeout(() => el.playerHint.classList.remove('visible'), PLAYER_HINT_MS);
  startPlayerPadPolling();
  focusPlayerFrame();
}

function attachPlayerFrameListeners(iframe) {
  let win;
  try {
    win = iframe.contentWindow;
  } catch (error) {
    return;
  }
  if (!win || iframe !== playerSession.iframe) return;
  win.addEventListener('keydown', onPlayerKeydown, true);
  win.addEventListener('keyup', onPlayerKeyup, true);
  win.addEventListener('mousemove', showPlayerControls, true);
}

function onPlayerKeydown(event) {
  if (!playerSession.active) return;
  window.LobbyHelpBar?.noteInputDevice('keyboard');
  if (playerSession.dialogOpen) {
    handlePlayerDialogKey(event);
    return;
  }
  if (event.key === 'Escape' && !event.repeat && playerSession.escapeTimer === null) {
    playerSession.escapeTimer = setTimeout(() => {
      playerSession.escapeTimer = null;
      requestPlayerExit();
    }, EXIT_HOLD_MS);
  }
}

function onPlayerKeyup(event) {
  if (event.key === 'Escape') {
    clearTimeout(playerSession.escapeTimer);
    playerSession.escapeTimer = null;
  }
}

// ---------- gamepad: hold Select+Start to exit, navigate the dialog ----------

function startPlayerPadPolling() {
  if (typeof navigator.getGamepads !== 'function') return;
  const tick = () => {
    if (!playerSession.active) return;
    pollPlayerPad(performance.now());
    playerSession.padFrame = requestAnimationFrame(tick);
  };
  playerSession.padFrame = requestAnimationFrame(tick);
}

function pollPlayerPad(now) {
  const pad = [...(navigator.getGamepads() || [])].find((candidate) => candidate && candidate.mapping === 'standard');
  if (!pad) return;
  const pressed = pad.buttons.map((button) => button.pressed === true || Number(button.value) >= 0.5);
  if (pressed.some(Boolean)) window.LobbyHelpBar?.noteInputDevice('gamepad');
  const previous = playerSession.padPrevious;
  const edge = (index) => pressed[index] && !previous[index];
  playerSession.padPrevious = pressed;

  if (playerSession.dialogOpen) {
    // A combo still held when the dialog closes must not reopen it.
    playerSession.padHoldSince = pressed[GAMEPAD_SELECT] && pressed[GAMEPAD_START] ? Infinity : null;
    if (edge(12) || edge(14)) movePlayerDialogSelection(-1);
    if (edge(13) || edge(15)) movePlayerDialogSelection(1);
    if (edge(0)) activatePlayerDialogSelection();
    if (edge(1)) closePlayerDialog();
    return;
  }
  if (pressed[GAMEPAD_SELECT] && pressed[GAMEPAD_START]) {
    if (playerSession.padHoldSince === null) playerSession.padHoldSince = now;
    else if (now - playerSession.padHoldSince >= EXIT_HOLD_MS) {
      playerSession.padHoldSince = Infinity; // released before it can fire again
      requestPlayerExit();
    }
  } else {
    playerSession.padHoldSince = null;
  }
}

// ---------- exit dialog ----------

// Dialog items in navigation order: Left/Up and Right/Down step through them.
function playerDialogButtons() {
  return [el.playerDialogExit, el.playerDialogCancel, el.playerDialogDontAsk];
}

function setDontAskAgain(checked) {
  el.playerDialogDontAsk.setAttribute('aria-checked', checked ? 'true' : 'false');
}

function requestPlayerExit() {
  if (!playerSession.active || playerSession.dialogOpen) return;
  if (effectiveSetting('player.confirmExit', playerSession.systemId, playerSession.romPath) === false) {
    closeInlinePlayer();
    return;
  }
  playerSession.dialogOpen = true;
  playerSession.dialogIndex = 0;
  setDontAskAgain(false);
  el.playerDialog.classList.add('open');
  updatePlayerDialogSelection();
}

function confirmPlayerExit() {
  if (el.playerDialogDontAsk.getAttribute('aria-checked') === 'true') {
    saveSettingChange({ level: 'global', systemId: null, gamePath: null }, 'player.confirmExit', false);
  }
  closeInlinePlayer();
}

function updatePlayerDialogSelection() {
  playerDialogButtons().forEach((button, index) => {
    button.classList.toggle('selected', index === playerSession.dialogIndex);
  });
  playerDialogButtons()[playerSession.dialogIndex]?.focus?.({ preventScroll: true });
}

function movePlayerDialogSelection(delta) {
  const count = playerDialogButtons().length;
  playerSession.dialogIndex = (playerSession.dialogIndex + delta + count) % count;
  updatePlayerDialogSelection();
}

function activatePlayerDialogSelection() {
  playerDialogButtons()[playerSession.dialogIndex]?.click();
}

function closePlayerDialog() {
  if (!playerSession.dialogOpen) return;
  playerSession.dialogOpen = false;
  el.playerDialog.classList.remove('open');
  focusPlayerFrame();
}

function handlePlayerDialogKey(event) {
  // Auto-repeat of a key held while the dialog opened (the Escape hold that
  // opened it) must not act on the dialog.
  if (event.repeat) {
    event.preventDefault?.();
    event.stopPropagation?.();
    return;
  }
  const keys = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Tab: event.shiftKey ? -1 : 1 };
  if (event.key in keys) movePlayerDialogSelection(keys[event.key]);
  else if (event.key === 'Enter' || event.key === ' ') activatePlayerDialogSelection();
  else if (event.key === 'Escape') closePlayerDialog();
  else return;
  event.preventDefault?.();
  event.stopPropagation?.();
}

// ---------- fullscreen ----------

// Real fullscreen when possible. When another element is already fullscreen
// (the start screen's GO FULLSCREEN makes the whole page fullscreen) Safari
// refuses a nested request, and a gamepad press is no user activation; in
// both cases the player fills the window instead, which looks the same.
function isPlayerFullscreen() {
  return document.fullscreenElement === el.player || el.player.classList.contains('is-filled');
}

function setPlayerFilled(filled) {
  el.player.classList.toggle('is-filled', filled);
  el.main.classList.toggle('is-filled', filled);
}

function enterPlayerFullscreen() {
  if (document.fullscreenElement || typeof el.player.requestFullscreen !== 'function') {
    setPlayerFilled(true);
    return;
  }
  Promise.resolve(el.player.requestFullscreen()).catch(() => {
    if (playerSession.active) setPlayerFilled(true);
  });
}

function exitPlayerFullscreen() {
  setPlayerFilled(false);
  if (document.fullscreenElement === el.player) document.exitFullscreen?.()?.catch?.(() => {});
}

function togglePlayerFullscreen() {
  if (isPlayerFullscreen()) exitPlayerFullscreen();
  else enterPlayerFullscreen();
  focusPlayerFrame();
}

// ---------- closing ----------

function recordPlayerSessionTime(startedAt, systemId, romPath) {
  if (!startedAt) return;
  const elapsed = Date.now() - startedAt;
  if (elapsed < MIN_COUNTED_PLAY_MS) return;
  try {
    LobbyLibraryState.addPlayTime?.(systemId, romPath, Math.round(elapsed / 1000));
  } catch (error) {
    // Play time is a statistic; it must never block closing the player.
  }
}

function closeInlinePlayer() {
  if (!playerSession.active) return;
  const { startedAt, systemId, romPath } = playerSession;
  playerSession.active = false;
  playerSession.dialogOpen = false;
  clearTimeout(playerSession.escapeTimer);
  clearTimeout(playerSession.controlsTimer);
  clearTimeout(playerSession.hintTimer);
  playerSession.escapeTimer = null;
  if (playerSession.padFrame !== null) cancelAnimationFrame?.(playerSession.padFrame);
  playerSession.padFrame = null;
  playerSession.iframe = null;

  el.playerScreen.replaceChildren();
  el.playerDialog.classList.remove('open');
  el.player.classList.remove('show-controls');
  el.playerHint.classList.remove('visible');
  exitPlayerFullscreen();
  el.main.classList.remove('is-playing', 'is-scene');

  recordPlayerSessionTime(startedAt, systemId, romPath);
  state.playerOpen = false;
  resumeLauncher();
  focusLauncherList();
}

el.playerExit.addEventListener('click', () => requestPlayerExit());
el.playerFullscreen.addEventListener('click', togglePlayerFullscreen);
el.playerDialogExit.addEventListener('click', confirmPlayerExit);
el.playerDialogDontAsk.addEventListener('click', () => {
  setDontAskAgain(el.playerDialogDontAsk.getAttribute('aria-checked') !== 'true');
});
el.playerDialogCancel.addEventListener('click', () => closePlayerDialog());
el.player.addEventListener('mousemove', showPlayerControls);
// Keys typed while focus is in the launcher document (e.g. after using the
// frame buttons) follow the same rules as keys inside the game.
document.addEventListener('keydown', onPlayerKeydown, true);
document.addEventListener('keyup', onPlayerKeyup, true);
