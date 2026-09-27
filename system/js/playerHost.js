// In-page player host. Runs player.html in a same-origin iframe inside the
// launcher: in place of the game panel (layout "panel") or filling the window
// (layout "scene"), inside a console + TV picture (when installed, see
// frameState.js), a CRT TV, an arcade cabinet or no frame. The arcade
// cabinet has a horizontal and a vertical monitor (player.arcadeScreen); AUTO
// picks one from the aspect ratio of the picture the core outputs.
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
// AUTO arcade monitor: how long and how often the core's aspect is checked
// after the game starts (some cores report it after the first frames).
const ARCADE_SCREEN_CHECK_MS = 250;
const ARCADE_SCREEN_CHECKS = 20;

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
  dialogMode: null,
  dialogIndex: 0,
  controlsTimer: null,
  hintTimer: null,
  arcadeScreenTimer: null,
  arcadeScreenChecks: 0,
};

// Events from player.js inside the iframe (same origin, direct call).
window.LobbyPlayerHost = Object.freeze({
  onPlayerEvent(event) {
    if (!playerSession.active) return;
    if (event === 'started' && !playerSession.startedAt) {
      playerSession.startedAt = Date.now();
      if (el.player.dataset.frame === 'arcade' && el.player.dataset.screen === 'auto') checkArcadeScreen();
    }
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

// The player page's EmulatorJS adapter (emulatorAdapter.js, the only code
// touching EmulatorJS internals) when it can read and load states; null means
// the features built on it (SAVE & EXIT, autosave) stay hidden.
function playerEmulatorAdapter() {
  let adapter;
  try {
    adapter = playerSession.iframe?.contentWindow?.LobbyPlayerSaves?.adapter;
  } catch (error) {
    return null;
  }
  return adapter?.capabilities?.().state ? adapter : null;
}

// The core's output aspect ratio (emulatorAdapter.js), or null.
function playerVideoAspect() {
  try {
    return playerSession.iframe?.contentWindow?.LobbyPlayerSaves?.adapter?.videoAspect?.() ?? null;
  } catch (error) {
    return null;
  }
}

// AUTO arcade monitor: the vertical one for a picture taller than wide. The
// horizontal monitor shows until the core reports its aspect.
function checkArcadeScreen() {
  clearTimeout(playerSession.arcadeScreenTimer);
  if (!playerSession.active || el.player.dataset.screen !== 'auto') return;
  const aspect = playerVideoAspect();
  if (aspect !== null) el.player.dataset.orientation = aspect < 1 ? 'vertical' : 'horizontal';
  if (++playerSession.arcadeScreenChecks < ARCADE_SCREEN_CHECKS) {
    playerSession.arcadeScreenTimer = setTimeout(checkArcadeScreen, ARCADE_SCREEN_CHECK_MS);
  }
}

function showPlayerControls() {
  if (!playerSession.active) return;
  el.player.classList.add('show-controls');
  clearTimeout(playerSession.controlsTimer);
  playerSession.controlsTimer = setTimeout(() => el.player.classList.remove('show-controls'), PLAYER_CONTROLS_MS);
}

// CONSOLE + TV: the installed picture drawn as layers (consoleFrames.js)
// behind and in front of the screen. Boxes are placed as percentages of the
// layered canvas, whose ratio becomes the frame's.
function applyConsoleFrame({ frame, url, tvFrame, tvUrl }) {
  const [imageWidth, imageHeight] = state.frames.manifest.imageSize;
  const { canvas, screen, layers } = LobbyConsoleFrames.layout(frame, { tvFrame });
  const [kx, ky, kw, kh] = canvas;
  const percent = (value) => `${Math.round(value * 1e6) / 1e4}%`;
  const place = (node, [x, y, w, h]) => Object.assign(node.style, {
    left: percent((x - kx) / kw), top: percent((y - ky) / kh), width: percent(w / kw), height: percent(h / kh),
  });
  el.playerFrame.style.setProperty('--frame-ratio', String(kw / kh));
  for (const layer of layers) {
    const [sx, sy, sw, sh] = layer.src;
    const node = document.createElement('div');
    node.className = `es-frame-layer es-frame-layer-${layer.kind}`;
    place(node, layer.dest);
    Object.assign(node.style, {
      backgroundImage: `url("${layer.image === 'tv' ? tvUrl : url}")`,
      backgroundSize: `${percent(imageWidth / sw)} ${percent(imageHeight / sh)}`,
      backgroundPosition: `${percent(sx / (imageWidth - sw))} ${percent(sy / (imageHeight - sh))}`,
    });
    if (layer.mirror) node.style.transform = 'scaleX(-1)';
    if (layer.mask) node.style.maskImage = node.style.webkitMaskImage = layer.mask;
    el.playerFrame.appendChild(node);
  }
  place(el.playerScreen, screen);
}

function clearConsoleFrame() {
  for (const node of [...el.playerFrame.children]) {
    if (node !== el.playerScreen) node.remove();
  }
  el.playerFrame.style.removeProperty?.('--frame-ratio');
  Object.assign(el.playerScreen.style, { left: '', top: '', width: '', height: '' });
}

function openInlinePlayer(url, { systemId, romPath, layout = 'scene', frame = 'console', arcadeScreen = 'auto', fullscreen = false }) {
  if (playerSession.active) closeInlinePlayer();

  clearConsoleFrame();
  el.player.dataset.layout = layout === 'panel' ? 'panel' : 'scene';
  const consoleFrame = frame === 'console' ? installedConsoleFrame(systemId, romPath) : null;
  if (consoleFrame) {
    el.player.dataset.frame = 'console';
    applyConsoleFrame(consoleFrame);
  } else if (frame === 'console') {
    // No console picture: the arcade cabinet or the CRT TV.
    el.player.dataset.frame = consoleFallbackFrame(systemId);
  } else {
    el.player.dataset.frame = ['crt-tv', 'arcade', 'none'].includes(frame) ? frame : 'crt-tv';
  }
  // The arcade monitor: fixed, or chosen once the game runs.
  const screen = ['horizontal', 'vertical'].includes(arcadeScreen) ? arcadeScreen : 'auto';
  el.player.dataset.screen = screen;
  el.player.dataset.orientation = screen === 'vertical' ? 'vertical' : 'horizontal';
  playerSession.arcadeScreenChecks = 0;
  clearTimeout(playerSession.arcadeScreenTimer);
  if (el.player.dataset.frame === 'arcade' && screen === 'auto' && typeof Image === 'function') {
    // Loaded ahead so switching to the vertical monitor does not flash.
    new Image().src = 'img/frames/arcade-vertical.jpg';
  }
  el.main.classList.add('is-playing');
  el.main.classList.toggle('is-scene', el.player.dataset.layout === 'scene');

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
    dialogMode: null,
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

// Dialog modes: 'confirm' (SAVE & EXIT · EXIT · CANCEL · DON'T ASK AGAIN),
// 'saving' (no buttons) and 'failed' (EXIT without saving · CANCEL).
// Items in navigation order, visible ones only: Left/Up and Right/Down step.
function playerDialogButtons() {
  return [el.playerDialogSave, el.playerDialogExit, el.playerDialogCancel, el.playerDialogDontAsk]
    .filter((button) => !button.hidden);
}

function setDontAskAgain(checked) {
  el.playerDialogDontAsk.setAttribute('aria-checked', checked ? 'true' : 'false');
}

function playerSetting(key) {
  return effectiveSetting(key, playerSession.systemId, playerSession.romPath);
}

// The player page's save API (playerSaves.js) when states can be read.
function playerSaves() {
  if (!playerEmulatorAdapter()) return null;
  try {
    return playerSession.iframe.contentWindow.LobbyPlayerSaves || null;
  } catch (error) {
    return null;
  }
}

function autosaveOnExit() {
  return playerSetting('player.autosaveOnExit') === true && !!playerSaves();
}

function showPlayerDialog(mode) {
  playerSession.dialogMode = mode;
  const canSave = !!playerSaves();
  const texts = {
    confirm: ['EXIT GAME?', autosaveOnExit() ? 'EXIT UPDATES THE AUTOSAVE.' : 'UNSAVED PROGRESS WILL BE LOST.'],
    saving: ['SAVING…', 'PLEASE WAIT.'],
    failed: ['SAVE FAILED', 'EXIT WITHOUT SAVING?'],
  };
  [el.playerDialogTitle.textContent, el.playerDialogText.textContent] = texts[mode];
  el.playerDialogSave.hidden = mode !== 'confirm' || !canSave;
  el.playerDialogExit.hidden = mode === 'saving';
  el.playerDialogCancel.hidden = mode === 'saving';
  el.playerDialogDontAsk.hidden = mode !== 'confirm';
  if (!playerSession.dialogOpen) {
    playerSession.dialogOpen = true;
    // The game stands still behind the dialog (when EmulatorJS allows it).
    if (mode === 'confirm') playerEmulatorAdapter()?.pause();
  }
  el.playerDialog.classList.add('open');
  playerSession.dialogIndex = 0;
  updatePlayerDialogSelection();
}

function requestPlayerExit() {
  if (!playerSession.active || playerSession.dialogOpen) return;
  // A fullscreen game would hide the dialog.
  exitGameFullscreen();
  if (playerSetting('player.confirmExit') === false) {
    if (autosaveOnExit()) exitWithSave('autosave');
    else closeInlinePlayer();
    return;
  }
  setDontAskAgain(false);
  showPlayerDialog('confirm');
}

function rememberDontAsk() {
  if (el.playerDialogDontAsk.getAttribute('aria-checked') === 'true' && !el.playerDialogDontAsk.hidden) {
    saveSettingChange({ level: 'global', systemId: null, gamePath: null }, 'player.confirmExit', false);
  }
}

// Saves (manual state or the autosave slot) and closes the player; when the
// save fails the dialog offers EXIT without saving or CANCEL.
async function exitWithSave(kind) {
  const saves = playerSaves();
  if (!saves || playerSession.dialogMode === 'saving') return;
  showPlayerDialog('saving');
  // Some cores (PSP) write states between frames, so the game must run.
  playerEmulatorAdapter()?.resume();
  let saved = false;
  try {
    await saves.saveState(kind);
    saved = true;
  } catch (error) {
    console.error('Save on exit failed:', error);
  }
  if (!playerSession.active) return;
  if (saved) closeInlinePlayer();
  else showPlayerDialog('failed');
}

function confirmPlayerExit() {
  if (playerSession.dialogMode === 'saving') return;
  rememberDontAsk();
  if (playerSession.dialogMode === 'confirm' && autosaveOnExit()) exitWithSave('autosave');
  else closeInlinePlayer();
}

function saveAndExit() {
  if (playerSession.dialogMode !== 'confirm') return;
  rememberDontAsk();
  exitWithSave('manual');
}

function updatePlayerDialogSelection() {
  playerDialogButtons().forEach((button, index) => {
    button.classList.toggle('selected', index === playerSession.dialogIndex);
  });
  playerDialogButtons()[playerSession.dialogIndex]?.focus?.({ preventScroll: true });
}

function movePlayerDialogSelection(delta) {
  const count = playerDialogButtons().length;
  if (count === 0) return;
  playerSession.dialogIndex = (playerSession.dialogIndex + delta + count) % count;
  updatePlayerDialogSelection();
}

function activatePlayerDialogSelection() {
  playerDialogButtons()[playerSession.dialogIndex]?.click();
}

function closePlayerDialog() {
  if (!playerSession.dialogOpen || playerSession.dialogMode === 'saving') return;
  playerSession.dialogOpen = false;
  playerSession.dialogMode = null;
  el.playerDialog.classList.remove('open');
  playerEmulatorAdapter()?.resume();
  focusPlayerFrame();
}

function handlePlayerDialogKey(event) {
  // Auto-repeat of a key held while the dialog opened (the Escape hold that
  // opened it) must not act on the dialog; nothing acts while saving.
  if (event.repeat || playerSession.dialogMode === 'saving') {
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
  return document.fullscreenElement === el.player || el.player.classList.contains('is-filled') || isGameFullscreen();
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
  exitGameFullscreen();
  if (isPlayerFullscreen()) exitPlayerFullscreen();
  else enterPlayerFullscreen();
  focusPlayerFrame();
}

// The game alone, without the frame: the player's iframe goes fullscreen
// (EmulatorJS scales itself), or fills the window where fullscreen is not
// possible (page already fullscreen in Safari, gamepad press).
function isGameFullscreen() {
  return (!!playerSession.iframe && document.fullscreenElement === playerSession.iframe) ||
    el.player.classList.contains('is-game-filled');
}

function setGameFilled(filled) {
  el.player.classList.toggle('is-game-filled', filled);
  el.main.classList.toggle('is-game-filled', filled);
}

function enterGameFullscreen() {
  const iframe = playerSession.iframe;
  if (!iframe) return;
  if (document.fullscreenElement || typeof iframe.requestFullscreen !== 'function') {
    setGameFilled(true);
    return;
  }
  Promise.resolve(iframe.requestFullscreen()).catch(() => {
    if (playerSession.active) setGameFilled(true);
  });
}

function exitGameFullscreen() {
  setGameFilled(false);
  if (playerSession.iframe && document.fullscreenElement === playerSession.iframe) {
    document.exitFullscreen?.()?.catch?.(() => {});
  }
}

function toggleGameFullscreen() {
  if (isGameFullscreen()) exitGameFullscreen();
  else enterGameFullscreen();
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
  playerSession.dialogMode = null;
  clearTimeout(playerSession.escapeTimer);
  clearTimeout(playerSession.controlsTimer);
  clearTimeout(playerSession.hintTimer);
  playerSession.escapeTimer = null;
  if (playerSession.padFrame !== null) cancelAnimationFrame?.(playerSession.padFrame);
  playerSession.padFrame = null;
  playerSession.iframe = null;

  el.playerScreen.replaceChildren();
  clearConsoleFrame();
  clearTimeout(playerSession.arcadeScreenTimer);
  el.playerDialog.classList.remove('open');
  el.player.classList.remove('show-controls');
  el.playerHint.classList.remove('visible');
  exitGameFullscreen();
  exitPlayerFullscreen();
  el.main.classList.remove('is-playing', 'is-scene');

  recordPlayerSessionTime(startedAt, systemId, romPath);
  state.playerOpen = false;
  resumeLauncher();
  focusLauncherList();
}

el.playerExit.addEventListener('click', () => requestPlayerExit());
el.playerFullscreen.addEventListener('click', togglePlayerFullscreen);
el.playerGameFullscreen.addEventListener('click', toggleGameFullscreen);
el.playerDialogSave.addEventListener('click', saveAndExit);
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
