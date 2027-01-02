// In-page player host. Runs player.html in a same-origin iframe that fills
// the window on black; EmulatorJS scales the game inside it to the largest
// size its aspect allows (Phase 7.9a: the console, TV and cabinet frames are
// gone, they made the game small and cost frame rate).
//
// The pause menu: the ✕ button (shown on mouse movement), holding Escape for
// EXIT_HOLD_MS (0.8 s since Phase 7.7a), pressing Select+Start together on a
// standard gamepad (no hold since Phase 7.5d: games rarely use the pair), or
// leaving fullscreen while the game plays opens it
// (RESUME · SAVE & EXIT · EXIT · FULLSCREEN, which the menu stays inside);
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
  name: '',
  controlsTimer: null,
  hintTimer: null,
  leavingFullscreen: false,
  escapeGuardUntil: 0,
  shaderUnsaved: false, // the shader kept last is not in the settings
  shaderSave: null, // the last shader on its way to the settings
  cheats: null, // the game's cheats (playerCheats.js)
  touch: false, // played by touch (touchPad.js in the player page)
};

// Events from player.js inside the iframe (same origin, direct call).
window.LobbyPlayerHost = Object.freeze({
  onPlayerEvent(event, detail) {
    if (!playerSession.active) return;
    if (event === 'touch') setPlayerTouch(detail === true);
    if (event === 'started' && !playerSession.startedAt) playerSession.startedAt = Date.now();
    // The menu was opened while the game loaded: it starts paused.
    if (event === 'started' && playerSession.dialogOpen && playerSession.dialogMode !== 'saving') playerPauseTarget()?.pause();
    if (event === 'started' || event === 'press-start') focusPlayerFrame();
    if (event === 'started') controllersGameStarted(detail);
  },
  // The LOAD STATE list (playerSaves.js) stands still under the menu.
  isMenuOpen: () => playerSession.active && playerSession.dialogOpen,
  // The arcade game's cheat files, for the core to read as it starts.
  cheatFiles: () => playerCheatFiles(),
});

// Played by touch: the pause button stays, and the help bar, which names keys,
// gives its room to the game.
function setPlayerTouch(on) {
  playerSession.touch = on;
  el.player.classList.toggle('touch', on);
  window.LobbyHelpBar?.refresh();
}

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

// The game's own saves, stored before its page goes (playerSaves.js
// leaveGame): a promise, or null when there is nothing to wait for. It
// needs no save states, unlike playerEmulatorAdapter().
function storeGameSaves() {
  try {
    return playerSession.iframe?.contentWindow?.LobbyPlayerSaves?.leaveGame?.() || null;
  } catch (error) {
    return null;
  }
}

// Whose save it could not store (the game's, or another game's that the
// browser still held).
function unstoredSaveText() {
  try {
    return playerSession.iframe.contentWindow.LobbyPlayerSaves.unstoredText();
  } catch (error) {
    return 'THE GAME\'S OWN SAVE OR SCORE';
  }
}

// An arcade game is closed to store its scores: nothing to go back to.
function isPlayerGameClosed() {
  try {
    return !!playerSession.iframe?.contentWindow?.LobbyPlayerSaves?.adapter?.isGameClosed?.();
  } catch (error) {
    return false;
  }
}

// A demo game's player (player.js, Phase 7.4c): pause, resume.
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

function showPlayerControls() {
  if (!playerSession.active) return;
  el.player.classList.add('show-controls');
  clearTimeout(playerSession.controlsTimer);
  playerSession.controlsTimer = setTimeout(() => el.player.classList.remove('show-controls'), PLAYER_CONTROLS_MS);
}

function openInlinePlayer(url, { systemId, romPath, fullscreen = 'off' }) {
  if (playerSession.active) closeInlinePlayer();
  el.main.classList.add('is-playing');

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
    leavingFullscreen: false,
    escapeGuardUntil: 0,
    shaderUnsaved: false,
    shaderSave: null,
    touch: false,
    cheats: startPlayerCheats(systemId, romPath),
  });

  // The Fullscreen API works when PLAY was a click or key press; after a
  // gamepad press the player stays as it is, filling the window.
  if (fullscreen === 'on' || fullscreen === true) enterPlayerFullscreen();

  // The help bar lists the pause menu's keys already; the on-screen hint is
  // for users who turned it off, and for fullscreen, which hides the bar.
  el.playerHint.classList.remove('visible');
  if (!helpBarEnabled() || fullscreen === 'on' || fullscreen === true || document.fullscreenElement) flashPlayerHint();
  startPlayerPadPolling();
  focusPlayerFrame();
}

function flashPlayerHint() {
  el.playerHint.classList.add('visible');
  clearTimeout(playerSession.hintTimer);
  playerSession.hintTimer = setTimeout(() => el.playerHint.classList.remove('visible'), PLAYER_HINT_MS);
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
    if (playerSession.dialogMode === 'cheats') {
      pollCheatsPad(now, pressed, previous, directions);
      return;
    }
    if (turned('up')) movePlayerDialogSelection(-1);
    if (turned('down')) movePlayerDialogSelection(1);
    if (playerSession.dialogMode === 'controllers' && (turned('left') || turned('right'))) movePlayerDialogSelection(1);
    if (turned('left')) stepShader(-1);
    if (turned('right')) stepShader(1);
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
// beneath it. Modes: 'menu' (RESUME · SAVE & EXIT · EXIT · FULLSCREEN ·
// CONTROLLERS · SHADER · CHEATS), 'shader' (the strip, below), 'cheats' (playerCheats.js), 'controllers' (controllersView.js), 'saving' (no items), 'failed' (EXIT
// without saving · RESUME) and 'unstored' (the game's own save is not stored:
// EXIT tries again and then leaves · RESUME). ↑↓ walk the items; a line under the menu explains the selected one.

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
  if (playerSession.dialogMode === 'controllers') return controllersView.buttons.map((button) => [button]);
  const visible = (button) => !button.hidden;
  const rows = ['failed', 'unstored'].includes(playerSession.dialogMode)
    ? [[el.playerDialogExit], [el.playerDialogResume]]
    : [[el.playerDialogResume], [el.playerDialogSave], [el.playerDialogExit], [el.playerDialogFullscreen], [el.playerDialogControllers], [el.playerDialogShader], [el.playerDialogCheats]];
  return rows.map((row) => row.filter(visible)).filter((row) => row.length > 0);
}

function pauseMenuHelp(button) {
  if (playerSession.dialogMode === 'failed') {
    return button === el.playerDialogExit ? 'Return to the library without saving.' : 'Back to the game.';
  }
  if (playerSession.dialogMode === 'unstored' && button === el.playerDialogExit) {
    return 'Try once more to store it, then return to the library.';
  }
  switch (button) {
    case el.playerDialogResume: return 'Back to the game.';
    case el.playerDialogSave: return 'Save the game where it is (a save state), then return to the library.';
    case el.playerDialogExit: return autosaveOnExit()
      ? 'Return to the library. The autosave is updated first.'
      : 'Return to the library. Progress since the last save is lost; the game\'s own save file is kept.';
    case el.playerDialogFullscreen: return isPlayerFullscreen()
      ? 'Leave fullscreen: the game fills the window.'
      : 'Fullscreen: the game fills the whole screen.';
    case el.playerDialogControllers: return 'Phones at home join as controllers with a QR code.';
    case el.playerDialogShader: return playerSession.shaderUnsaved
      ? 'This shader could not be saved (check the settings/ folder). Open it and press OK to try again.'
      : 'See each shader on the game and keep one for it.';
    case el.playerDialogCheats: return 'Cheats for this game, switched on and off by name. All are off at the next start.';
    default: return '';
  }
}

function showPlayerDialog(mode) {
  playerSession.dialogMode = mode;
  const texts = { menu: 'PAUSED', saving: 'SAVING…', failed: 'SAVE FAILED', unstored: 'NOT STORED' };
  const questions = { saving: 'PLEASE WAIT.', failed: 'EXIT WITHOUT SAVING?' };
  el.playerDialogTitle.textContent = texts[mode];
  el.playerDialogGame.textContent = mode === 'menu' ? String(playerSession.name || '').toUpperCase() : '';
  el.playerDialogText.textContent = mode === 'unstored' ? `${unstoredSaveText()} MAY NOT BE STORED. EXIT?` : questions[mode] || '';
  el.playerDialogText.hidden = mode === 'menu';
  el.playerDialogResume.hidden = mode === 'saving' || isPlayerGameClosed();
  // With autosave on exit, EXIT saves already: no second save item.
  el.playerDialogSave.hidden = mode !== 'menu' || !playerSaves() || autosaveOnExit();
  el.playerDialogExit.hidden = mode === 'saving';
  // No fullscreen of a page's part on an iPhone.
  el.playerDialogFullscreen.hidden = mode !== 'menu' || (playerSession.touch && typeof el.player.requestFullscreen !== 'function');
  el.playerDialogFullscreen.textContent = isPlayerFullscreen() ? 'LEAVE FULLSCREEN' : 'FULLSCREEN';
  renderControllersButton(mode);
  renderShaderButton(mode);
  renderCheatsButton(mode);
  if (!playerSession.dialogOpen) {
    playerSession.dialogOpen = true;
    // The game stands still beneath the menu (when EmulatorJS allows it).
    if (mode === 'menu') playerPauseTarget()?.pause();
  }
  syncControllers();
  el.playerDialog.classList.add('open');
  playerSession.dialogRow = 0;
  updatePlayerDialogSelection();
}

function requestPlayerExit() {
  if (!playerSession.active || playerSession.dialogOpen) return;
  showPlayerDialog('menu');
}

// Saves (manual state or the autosave slot) and closes the player; when the
// save fails the menu offers EXIT without saving or RESUME.
async function exitWithSave(kind) {
  const saves = playerSaves();
  if (!saves || playerSession.dialogMode === 'saving') return;
  showPlayerDialog('saving');
  // Some cores (PSP) write states between frames, so the game must run until
  // the state is taken.
  const adapter = playerEmulatorAdapter();
  let running = true;
  const stop = () => {
    if (running) {
      adapter?.pause();
      adapter?.holdRedraws?.(); // no frame while the state goes to the disk
    }
    running = false;
  };
  adapter?.resume();
  let saved = false;
  try {
    await saves.saveState(kind, null, stop);
    saved = true;
  } catch (error) {
    console.error('Save on exit failed:', error);
  }
  if (!playerSession.active) return;
  stop(); // also when no state could be taken
  if (saved) {
    await leavePlayer();
    return;
  }
  showPlayerDialog('failed');
  adapter?.allowRedraws?.();
}

function confirmPlayerExit() {
  if (playerSession.dialogMode === 'saving') return;
  if (playerSession.dialogMode === 'menu' && autosaveOnExit()) exitWithSave('autosave');
  else leavePlayer();
}

// Closes the player once the game's own saves are stored; the menu shows
// SAVING… meanwhile, and a browser that does not answer holds it 3 s at most.
// When they could not be stored the menu asks first (the page may hold the
// only copy); EXIT there tries again and leaves either way.
async function leavePlayer() {
  const { iframe, dialogMode } = playerSession;
  const storing = storeGameSaves();
  let stored = true;
  if (storing) {
    showPlayerDialog('saving');
    stored = await storing;
  }
  if (!playerSession.active || playerSession.iframe !== iframe) return;
  if (!stored) console.error('The game\'s own saves may not have been stored.');
  if (!stored && dialogMode !== 'unstored') {
    showPlayerDialog('unstored');
    return;
  }
  const status = stored ? null : `${unstoredSaveText()} MAY NOT HAVE BEEN STORED.`;
  closeInlinePlayer();
  if (status) showStatus(status, { scope: 'player' });
}

function saveAndExit() {
  if (playerSession.dialogMode === 'menu') exitWithSave('manual');
}

// FULLSCREEN: closes the menu, then switches fullscreen.
function pauseMenuFullscreen() {
  if (playerSession.dialogMode !== 'menu') return;
  closePlayerDialog();
  togglePlayerFullscreen();
}

function updatePlayerDialogSelection() {
  const rows = pauseMenuRows();
  playerSession.dialogRow = Math.max(0, Math.min(playerSession.dialogRow, rows.length - 1));
  const selected = rows[playerSession.dialogRow]?.[0] || null;
  for (const button of [el.playerDialogResume, el.playerDialogSave, el.playerDialogExit, el.playerDialogFullscreen, el.playerDialogControllers, el.playerDialogShader, el.playerDialogCheats, ...controllersView.buttons]) {
    button.classList.toggle('selected', button === selected);
  }
  el.playerDialogHelp.textContent = selected ? pauseMenuHelp(selected) : '';
}

// ↑↓ walk the items and wrap around; the menu is one column (Phase 7.9a).
function movePlayerDialogSelection(delta) {
  if (['shader', 'cheats'].includes(playerSession.dialogMode)) return;
  const rows = pauseMenuRows();
  if (rows.length === 0) return;
  playerSession.dialogRow = (playerSession.dialogRow + delta + rows.length) % rows.length;
  updatePlayerDialogSelection();
}

function activatePlayerDialogSelection() {
  if (playerSession.dialogMode === 'cheats') {
    activateCheatsRow();
    return;
  }
  if (playerSession.dialogMode === 'shader') {
    closeShaderStrip(true);
    return;
  }
  pauseMenuRows()[playerSession.dialogRow]?.[0]?.click();
}

function closePlayerDialog() {
  if (!playerSession.dialogOpen || playerSession.dialogMode === 'saving' || isPlayerGameClosed()) return;
  if (playerSession.dialogMode === 'shader') {
    closeShaderStrip(false);
    return;
  }
  if (playerSession.dialogMode === 'cheats') {
    cheatsBack();
    return;
  }
  if (playerSession.dialogMode === 'controllers') {
    closeControllersPanel();
    return;
  }
  playerSession.dialogOpen = false;
  playerSession.dialogMode = null;
  el.playerDialog.classList.remove('open');
  // Opened over the LOAD STATE list, which keeps the game paused.
  if (playerSaves()?.isOverlayOpen?.()) playerEmulatorAdapter()?.allowRedraws?.();
  else playerPauseTarget()?.resume();
  focusPlayerFrame();
  syncControllers();
}

function handlePlayerDialogKey(event) {
  // Auto-repeat of a key held while the menu opened (the Escape hold that
  // opened it) must not act on it; nothing acts while saving.
  // Nor may the Escape that left fullscreen and so opened it, where the
  // browser passes that key on to the page.
  const leftFullscreen = event.key === 'Escape' && Date.now() < playerSession.escapeGuardUntil;
  if (playerSession.dialogMode === 'cheats' && !leftFullscreen) {
    handleCheatsKey(event);
    return;
  }
  if (event.repeat || leftFullscreen || playerSession.dialogMode === 'saving') {
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    return;
  }
  const moves = { ArrowUp: -1, ArrowDown: 1, Tab: event.shiftKey ? -1 : 1, ...(playerSession.dialogMode === 'controllers' && { ArrowLeft: -1, ArrowRight: 1 }) };
  if (event.key in moves) movePlayerDialogSelection(moves[event.key]);
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') stepShader(event.key === 'ArrowLeft' ? -1 : 1);
  else if (event.key === 'Enter' || event.key === ' ') activatePlayerDialogSelection();
  else if (event.key === 'Escape') closePlayerDialog();
  else {
    // Not the menu's: the browser may have it, the page beneath may not.
    event.stopImmediatePropagation?.();
    return;
  }
  // "Immediate": the LOAD STATE list listens on the same window.
  event.preventDefault?.();
  event.stopImmediatePropagation?.();
}

// ---------- SHADER (1.1) ----------
// The menu's last button names the shader in use and puts a strip in the
// menu's place, on the undimmed game: ← → show the next shader at once (the
// game stands still meanwhile), Enter / A / OK keeps it for this game, Esc /
// B / UNDO puts the one before back. Both return to the menu.

const SHADER_SETTING = 'player.shader';

// The player's adapter when its EmulatorJS can change the shader, else null
// (a demo game has none).
function playerShaderAdapter() {
  try {
    const adapter = playerSession.iframe?.contentWindow?.LobbyPlayerSaves?.adapter;
    return adapter?.capabilities?.().shader ? adapter : null;
  } catch (error) {
    return null;
  }
}

// EmulatorJS's own menu has shaders the setting does not: those show their
// file's name.
function shaderLabel(name) {
  const labels = LobbySettingsSchema.getDefinition(SHADER_SETTING).labels;
  return labels[name] || String(name).replace(/\.glslp$/, '').toUpperCase();
}

function renderShaderButton(mode = playerSession.dialogMode) {
  const adapter = mode === 'menu' ? playerShaderAdapter() : null;
  el.playerDialogShader.hidden = !adapter;
  if (adapter) el.playerDialogShader.textContent = `SHADER: ${shaderLabel(adapter.runningOptions().shader)}`;
}

function openShaderStrip() {
  const adapter = playerShaderAdapter();
  if (playerSession.dialogMode !== 'menu' || !adapter) return;
  const { shader } = adapter.runningOptions();
  // Where the menu comes back to, also after a click.
  playerSession.dialogRow = pauseMenuRows().findIndex(([button]) => button === el.playerDialogShader);
  playerSession.dialogMode = 'shader';
  playerSession.shaderBefore = shader;
  playerSession.shader = shader;
  el.playerShaderName.textContent = shaderLabel(shader);
  el.playerDialog.classList.add('choosing-shader');
}

// Returns whether this EmulatorJS has the shader.
function showPlayerShader(name) {
  const adapter = playerShaderAdapter();
  if (!adapter?.showShader(name)) return false;
  playerSession.shader = name;
  el.playerShaderName.textContent = shaderLabel(name);
  adapter.redrawPaused();
  return true;
}

function stepShader(delta) {
  if (playerSession.dialogMode !== 'shader') return;
  const { values } = LobbySettingsSchema.getDefinition(SHADER_SETTING);
  // From a shader of EmulatorJS's own menu: the first or the last one.
  let index = values.indexOf(playerSession.shader);
  if (index < 0) index = delta > 0 ? -1 : values.length;
  for (let tried = 0; tried < values.length; tried++) {
    index = (index + delta + values.length) % values.length;
    if (showPlayerShader(values[index])) return;
  }
}

function closeShaderStrip(keep) {
  if (playerSession.dialogMode !== 'shader') return;
  const { shader, shaderBefore } = playerSession;
  if (keep) keepPlayerShader(shader);
  else if (shader !== shaderBefore) showPlayerShader(shaderBefore);
  playerSession.dialogMode = 'menu';
  el.playerDialog.classList.remove('choosing-shader');
  renderShaderButton();
  updatePlayerDialogSelection();
}

// Kept as the game's own setting. What the game would have without one
// needs none: its line goes. OK always writes: a save before it may still be
// on its way, so what the settings say here proves nothing. EmulatorJS's own choice goes at once (the player
// may close before the answer) and comes back when this one could not be
// saved; the menu then says so and OK tries again.
async function keepPlayerShader(shader) {
  const { iframe, systemId, romPath } = playerSession;
  const adapter = playerShaderAdapter();
  // One that only EmulatorJS's menu has stays a choice of that menu.
  if (!LobbySettingsSchema.getDefinition(SHADER_SETTING).values.includes(shader)) {
    playerSession.shaderUnsaved = false;
    return;
  }
  const gamePath = LobbySettingsSchema.gamePathFor(systemId, romPath);
  if (!gamePath) { // a path the settings file cannot hold
    playerSession.shaderUnsaved = true;
    return;
  }
  const scope = settingsScope('game', { systemId, gamePath });
  const others = state.settings.entries.filter((entry) => !sameSettingsScope(entry.scope, scope));
  const inherited = LobbySettingsSchema.resolveSettings(others, { systemId, gamePath })[SHADER_SETTING].value;
  // Several quick choices share what is put back, and only the last decides.
  const save = { putBack: adapter?.forgetSavedShader() || playerSession.shaderSave?.putBack || null };
  playerSession.shaderSave = save;
  const saved = await saveSettingChange(scope, SHADER_SETTING, shader === inherited ? null : shader);
  if (playerSession.iframe !== iframe) return;
  if (playerSession.shaderSave !== save) {
    // This one is the settings' now. A choice made in EmulatorJS's menu
    // after it is still the later one's to put back.
    const later = playerSession.shaderSave;
    if (saved && later?.putBack === save.putBack) later.putBack = null;
    return;
  }
  playerSession.shaderSave = null;
  playerSession.shaderUnsaved = !saved;
  if (!saved) save.putBack?.();
  if (playerSession.dialogOpen) updatePlayerDialogSelection();
}

// ---------- fullscreen ----------

// The player already fills the window; fullscreen takes the whole screen.
// It is the player element, so the pause menu and the corner buttons stay
// inside it. A page already fullscreen (the start screen's GO FULLSCREEN)
// counts; a gamepad press is no user activation, so the player then stays
// as it is.
function isPlayerFullscreen() {
  return !!document.fullscreenElement;
}

function enterPlayerFullscreen() {
  if (document.fullscreenElement || typeof el.player.requestFullscreen !== 'function') return;
  Promise.resolve(el.player.requestFullscreen()).catch(() => {});
}

function exitPlayerFullscreen() {
  if (!document.fullscreenElement) return;
  playerSession.leavingFullscreen = true;
  Promise.resolve(document.exitFullscreen?.()).catch(() => { playerSession.leavingFullscreen = false; });
}

// In fullscreen the browser takes the first Escape to leave it, and no page
// can stop that (Chrome's Keyboard Lock is not in Safari), so a held Escape
// could not reach the pause menu there. Leaving fullscreen while a game
// plays therefore opens the menu, unless Lobby240p left it itself (LEAVE
// FULLSCREEN, the ⛶ button, closing the player).
const FULLSCREEN_ESCAPE_GUARD_MS = 500;

function onPlayerFullscreenChange() {
  if (document.fullscreenElement) {
    // The help bar hides in fullscreen: the hint says the keys instead.
    if (playerSession.active && !playerSession.dialogOpen) flashPlayerHint();
    return;
  }
  if (playerSession.leavingFullscreen) {
    playerSession.leavingFullscreen = false;
    return;
  }
  // Escape is UNDO on the shader strip, also the one that left fullscreen.
  if (playerSession.active && playerSession.dialogMode === 'shader') {
    playerSession.escapeGuardUntil = Date.now() + FULLSCREEN_ESCAPE_GUARD_MS;
    closeShaderStrip(false);
    return;
  }
  // So is BACK in the CHEATS list.
  if (playerSession.active && playerSession.dialogMode === 'cheats') {
    playerSession.escapeGuardUntil = Date.now() + FULLSCREEN_ESCAPE_GUARD_MS;
    cheatsBack();
    return;
  }
  if (!playerSession.active || playerSession.dialogOpen) return;
  playerSession.escapeGuardUntil = Date.now() + FULLSCREEN_ESCAPE_GUARD_MS;
  showPlayerDialog('menu');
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
  playerSession.dialogMode = null;
  clearTimeout(playerSession.escapeTimer);
  clearTimeout(playerSession.controlsTimer);
  clearTimeout(playerSession.hintTimer);
  playerSession.escapeTimer = null;
  if (playerSession.padFrame !== null) cancelAnimationFrame?.(playerSession.padFrame);
  playerSession.padFrame = null;
  playerSession.iframe = null;
  playerSession.shaderSave = null; // its putBack holds the whole emulator
  playerSession.cheats = null;
  el.playerCheats.replaceChildren();

  el.playerScreen.replaceChildren();
  el.playerDialog.classList.remove('open', 'choosing-shader', 'choosing-cheats', 'choosing-controllers');
  el.playerControllers.replaceChildren();
  controllersView.buttons = [];
  el.player.classList.remove('show-controls', 'touch');
  el.playerHint.classList.remove('visible');
  if (document.fullscreenElement === el.player) exitPlayerFullscreen();
  el.main.classList.remove('is-playing');

  recordPlayerSessionTime(startedAt, systemId, romPath);
  state.playerOpen = false;
  controllersGameEnded();
  resumeLauncher();
  focusLauncherList();
  // A newer tab opened while the game was playing here.
  if (!tabGuard.isActive()) showOtherTabNotice();
}

el.playerExit.addEventListener('click', () => requestPlayerExit());
el.playerFullscreen.addEventListener('click', togglePlayerFullscreen);
el.playerDialogSave.addEventListener('click', saveAndExit);
el.playerDialogExit.addEventListener('click', confirmPlayerExit);
el.playerDialogResume.addEventListener('click', () => closePlayerDialog());
el.playerDialogFullscreen.addEventListener('click', pauseMenuFullscreen);
el.playerDialogShader.addEventListener('click', openShaderStrip);
el.playerShaderPrevious.addEventListener('click', () => stepShader(-1));
el.playerShaderNext.addEventListener('click', () => stepShader(1));
el.playerShaderUndo.addEventListener('click', () => closeShaderStrip(false));
el.playerShaderKeep.addEventListener('click', () => closeShaderStrip(true));
el.player.addEventListener('mousemove', showPlayerControls);
// Keys typed while focus is in the launcher document (e.g. after using the
// corner buttons) follow the same rules as keys inside the game.
document.addEventListener('keydown', onPlayerKeydown, true);
document.addEventListener('keyup', onPlayerKeyup, true);
document.addEventListener('fullscreenchange', onPlayerFullscreenChange);
