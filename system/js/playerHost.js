// In-page player host. Runs player.html in a same-origin iframe inside the
// launcher: in place of the game panel (layout "panel") or filling the window
// (layout "scene"), inside a console + TV picture (when installed, see
// frameState.js), a CRT TV, an arcade cabinet or no frame. The arcade
// cabinet has a horizontal and a vertical monitor (player.arcadeScreen); AUTO
// picks one from the aspect ratio of the picture the core outputs.
//
// The pause menu: the ✕ button (shown on mouse movement), holding Escape for
// EXIT_HOLD_MS (0.8 s since Phase 7.7a), or pressing Select+Start together on a standard gamepad (no
// hold since Phase 7.5d: games rarely use the pair) opens it
// (RESUME · SAVE & EXIT · EXIT · fullscreen with or without the frame; a game
// paused in GAME ONLY goes back to it on RESUME);
// exiting removes the iframe, which tears EmulatorJS down, and resumes the
// launcher. Because the iframe is same-origin, the host listens to keys
// inside it; the game still receives every key except while the menu is
// open.

const EXIT_HOLD_MS = 800;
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
  padPreviousDirections: {},
  padFrame: null,
  dialogOpen: false,
  dialogMode: null,
  dialogRow: 0,
  dialogColumn: 0,
  name: '',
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

// A demo game's player (player.js, Phase 7.4c): pause, resume, videoAspect.
function playerDemo() {
  try {
    return playerSession.iframe?.contentWindow?.LobbyDemoPlayer || null;
  } catch (error) {
    return null;
  }
}

// What the pause menu stops: the game, or a demo game's video.
function playerPauseTarget() {
  return playerEmulatorAdapter() || playerDemo();
}

// The core's output aspect ratio (emulatorAdapter.js), or the demo video's; null.
function playerVideoAspect() {
  try {
    const demo = playerDemo();
    if (demo) return demo.videoAspect();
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

function openInlinePlayer(url, { systemId, romPath, layout = 'scene', frame = 'console', arcadeScreen = 'auto', fullscreen = 'off' }) {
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
    name: state.activeGame?.romPath === romPath ? state.activeGame.name : '',
    openedAt: Date.now(),
    startedAt: 0,
    padHoldSince: null,
    padPrevious: [],
    padPreviousDirections: {},
    dialogOpen: false,
    dialogMode: null,
    resumeGameOnly: false,
  });

  // The Fullscreen API works when PLAY was a click or key press; a
  // gamepad-triggered launch falls back to filling the window. TV + GAME
  // takes the frame along, GAME ONLY the game alone.
  if (fullscreen === 'game') enterGameFullscreen();
  else if (fullscreen === 'tv' || fullscreen === true) enterPlayerFullscreen();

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

// ---------- gamepad: Select+Start to exit, navigate the dialog ----------

function startPlayerPadPolling() {
  if (typeof navigator.getGamepads !== 'function') return;
  const tick = () => {
    if (!playerSession.active) return;
    pollPlayerPad(performance.now());
    playerSession.padFrame = requestAnimationFrame(tick);
  };
  playerSession.padFrame = requestAnimationFrame(tick);
}

// The player page's PRESS START layer (player.js), or null.
function playerPressStart() {
  try {
    return playerSession.iframe?.contentWindow?.LobbyPressStart || null;
  } catch (error) {
    return null;
  }
}

// The menu's directions: the D-pad or either stick (gamepadNavigation.js),
// so an arcade stick on DP, LS or RS steers it.
function padDirections(pad, pressed) {
  const read = window.LobbyGamepadNavigation?.readDirections;
  if (typeof read === 'function') return read(pad);
  return { up: pressed[12], down: pressed[13], left: pressed[14], right: pressed[15] };
}

// The pads as the player page sees them: that page has the focus while a
// game runs, and Chrome let the launcher's own view miss a quick
// Select+Start then (Phase 7.5d); the launcher's view is the fallback.
function playerGamepads() {
  try {
    const own = playerSession.iframe?.contentWindow?.navigator?.getGamepads?.();
    if (own && [...own].some(Boolean)) return [...own];
  } catch (error) {
    // The page is gone or not ready: use the launcher's view.
  }
  return [...(navigator.getGamepads() || [])];
}

function pollPlayerPad(now) {
  const pad = playerGamepads().find((candidate) => candidate && candidate.mapping === 'standard');
  if (!pad) return;
  const pressed = pad.buttons.map((button) => button.pressed === true || Number(button.value) >= 0.5);
  if (pressed.some(Boolean)) window.LobbyHelpBar?.noteInputDevice('gamepad');
  const previous = playerSession.padPrevious;
  const edge = (index) => pressed[index] && !previous[index];
  playerSession.padPrevious = pressed;
  const directions = padDirections(pad, pressed);
  const previousDirections = playerSession.padPreviousDirections || {};
  const turned = (name) => directions[name] && !previousDirections[name];
  playerSession.padPreviousDirections = directions;

  // PRESS START: A or Start cannot start the game (no user activation);
  // the layer says a click or key is needed.
  const layer = playerPressStart();
  if (layer?.visible() && (edge(0) || edge(GAMEPAD_START))) {
    layer.explainGamepad();
    return;
  }

  if (playerSession.dialogOpen) {
    // A combo still held when the dialog closes must not reopen it.
    playerSession.padHoldSince = pressed[GAMEPAD_SELECT] && pressed[GAMEPAD_START] ? Infinity : null;
    if (turned('up')) movePlayerDialogSelection(-1, 'vertical');
    if (turned('down')) movePlayerDialogSelection(1, 'vertical');
    if (turned('left')) movePlayerDialogSelection(-1, 'horizontal');
    if (turned('right')) movePlayerDialogSelection(1, 'horizontal');
    if (edge(0)) activatePlayerDialogSelection();
    if (edge(1)) closePlayerDialog();
    return;
  }
  // Select+Start together opens the menu at once; the pair must be let go
  // before it can open it again.
  if (pressed[GAMEPAD_SELECT] && pressed[GAMEPAD_START]) {
    if (playerSession.padHoldSince === null) {
      playerSession.padHoldSince = Infinity;
      requestPlayerExit();
    }
  } else {
    playerSession.padHoldSince = null;
  }
}

// ---------- pause menu ----------

// Opened by holding Esc, pressing Select+Start, or with ✕. The game is paused
// beneath it. Modes: 'menu' (RESUME · SAVE & EXIT · EXIT, then the
// fullscreen pair TV + GAME · GAME ONLY), 'saving' (no items) and 'failed'
// (EXIT without saving · RESUME). ↑↓ walk the rows, ←→ switch within the
// pair; a line under the menu explains the selected item.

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

// Visible items as rows; the fullscreen pair is one row.
function pauseMenuRows() {
  const visible = (button) => !button.hidden;
  const rows = playerSession.dialogMode === 'failed'
    ? [[el.playerDialogExit], [el.playerDialogResume]]
    : [[el.playerDialogResume], [el.playerDialogSave], [el.playerDialogExit], [el.playerDialogTv, el.playerDialogGameOnly]];
  return rows.map((row) => row.filter(visible)).filter((row) => row.length > 0);
}

function pauseMenuHelp(button) {
  if (playerSession.dialogMode === 'failed') {
    return button === el.playerDialogExit ? 'Return to the library without saving.' : 'Back to the game.';
  }
  switch (button) {
    case el.playerDialogResume: return 'Back to the game.';
    case el.playerDialogSave: return 'Save the game where it is (a save state), then return to the library.';
    case el.playerDialogExit: return autosaveOnExit()
      ? 'Return to the library. The autosave is updated first.'
      : 'Return to the library. Progress since the last save is lost; the game\'s own save file is kept.';
    case el.playerDialogTv: return isPlayerFullscreen()
      ? 'Leave fullscreen.'
      : 'Fullscreen with the frame: the whole screen shows the TV or cabinet and the game, as you see them now.';
    case el.playerDialogGameOnly: return 'Fullscreen, game only: the whole screen shows the game alone, without the frame. Choose again to go back.';
    default: return '';
  }
}

// Centres the menu on the frame's screen, or on the whole player when that
// screen is too small to hold it.
function placePauseMenu() {
  const player = el.player.getBoundingClientRect?.();
  const screen = el.playerScreen.getBoundingClientRect?.();
  const fits = player && screen && screen.width >= 300 && screen.height >= 300;
  Object.assign(el.playerDialog.style, fits ? {
    left: `${screen.left - player.left}px`,
    top: `${screen.top - player.top}px`,
    width: `${screen.width}px`,
    height: `${screen.height}px`,
  } : { left: '', top: '', width: '', height: '' });
}

function showPlayerDialog(mode) {
  playerSession.dialogMode = mode;
  const texts = { menu: 'PAUSED', saving: 'SAVING…', failed: 'SAVE FAILED' };
  el.playerDialogTitle.textContent = texts[mode];
  el.playerDialogGame.textContent = mode === 'menu' ? String(playerSession.name || '').toUpperCase() : '';
  el.playerDialogText.textContent = mode === 'saving' ? 'PLEASE WAIT.' : mode === 'failed' ? 'EXIT WITHOUT SAVING?' : '';
  el.playerDialogText.hidden = mode === 'menu';
  el.playerDialogResume.hidden = mode === 'saving';
  // With autosave on exit, EXIT saves already: no second save item.
  el.playerDialogSave.hidden = mode !== 'menu' || !playerSaves() || autosaveOnExit();
  el.playerDialogExit.hidden = mode === 'saving';
  el.playerDialogFullscreen.hidden = mode !== 'menu';
  if (!playerSession.dialogOpen) {
    playerSession.dialogOpen = true;
    // The game stands still beneath the menu (when EmulatorJS allows it).
    if (mode === 'menu') playerPauseTarget()?.pause();
  }
  placePauseMenu();
  el.playerDialog.classList.add('open');
  playerSession.dialogRow = 0;
  playerSession.dialogColumn = 0;
  updatePlayerDialogSelection();
}

function requestPlayerExit() {
  if (!playerSession.active || playerSession.dialogOpen) return;
  // A fullscreen game would hide the menu; RESUME brings it back.
  playerSession.resumeGameOnly = isGameFullscreen();
  exitGameFullscreen();
  showPlayerDialog('menu');
}

// Saves (manual state or the autosave slot) and closes the player; when the
// save fails the menu offers EXIT without saving or RESUME.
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
  if (playerSession.dialogMode === 'menu' && autosaveOnExit()) exitWithSave('autosave');
  else closeInlinePlayer();
}

function saveAndExit() {
  if (playerSession.dialogMode === 'menu') exitWithSave('manual');
}

// TV + GAME / GAME ONLY: closes the menu, then switches that fullscreen.
function pauseMenuFullscreen(toggle) {
  if (playerSession.dialogMode !== 'menu') return;
  playerSession.resumeGameOnly = false;
  closePlayerDialog();
  toggle();
}

function updatePlayerDialogSelection() {
  const rows = pauseMenuRows();
  playerSession.dialogRow = Math.max(0, Math.min(playerSession.dialogRow, rows.length - 1));
  const row = rows[playerSession.dialogRow] || [];
  playerSession.dialogColumn = Math.max(0, Math.min(playerSession.dialogColumn, row.length - 1));
  const selected = row[playerSession.dialogColumn] || null;
  for (const button of [el.playerDialogResume, el.playerDialogSave, el.playerDialogExit, el.playerDialogTv, el.playerDialogGameOnly]) {
    button.classList.toggle('selected', button === selected);
  }
  el.playerDialogHelp.textContent = selected ? pauseMenuHelp(selected) : '';
}

// ↑↓ (axis 'vertical') walk every item in order, the fullscreen pair's two
// included (Phase 7.7a); ←→ switch within the pair.
function movePlayerDialogSelection(delta, axis = 'vertical') {
  const rows = pauseMenuRows();
  if (rows.length === 0) return;
  if (axis === 'horizontal') {
    const row = rows[playerSession.dialogRow];
    if (row.length < 2) return;
    playerSession.dialogColumn = (playerSession.dialogColumn + delta + row.length) % row.length;
  } else {
    const items = rows.flatMap((row, rowIndex) => row.map((button, column) => [rowIndex, column]));
    const current = items.findIndex(([row, column]) => row === playerSession.dialogRow && column === playerSession.dialogColumn);
    [playerSession.dialogRow, playerSession.dialogColumn] = items[(Math.max(0, current) + delta + items.length) % items.length];
  }
  updatePlayerDialogSelection();
}

function activatePlayerDialogSelection() {
  const row = pauseMenuRows()[playerSession.dialogRow] || [];
  row[playerSession.dialogColumn]?.click();
}

function closePlayerDialog() {
  if (!playerSession.dialogOpen || playerSession.dialogMode === 'saving') return;
  playerSession.dialogOpen = false;
  playerSession.dialogMode = null;
  el.playerDialog.classList.remove('open');
  playerPauseTarget()?.resume();
  if (playerSession.resumeGameOnly) enterGameFullscreen();
  playerSession.resumeGameOnly = false;
  focusPlayerFrame();
}

function handlePlayerDialogKey(event) {
  // Auto-repeat of a key held while the menu opened (the Escape hold that
  // opened it) must not act on it; nothing acts while saving.
  if (event.repeat || playerSession.dialogMode === 'saving') {
    event.preventDefault?.();
    event.stopPropagation?.();
    return;
  }
  const vertical = { ArrowUp: -1, ArrowDown: 1, Tab: event.shiftKey ? -1 : 1 };
  const horizontal = { ArrowLeft: -1, ArrowRight: 1 };
  if (event.key in vertical) movePlayerDialogSelection(vertical[event.key], 'vertical');
  else if (event.key in horizontal) movePlayerDialogSelection(horizontal[event.key], 'horizontal');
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
el.playerDialogResume.addEventListener('click', () => closePlayerDialog());
el.playerDialogTv.addEventListener('click', () => pauseMenuFullscreen(togglePlayerFullscreen));
el.playerDialogGameOnly.addEventListener('click', () => pauseMenuFullscreen(toggleGameFullscreen));
el.player.addEventListener('mousemove', showPlayerControls);
// Keys typed while focus is in the launcher document (e.g. after using the
// frame buttons) follow the same rules as keys inside the game.
document.addEventListener('keydown', onPlayerKeydown, true);
document.addEventListener('keyup', onPlayerKeyup, true);
