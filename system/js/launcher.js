// Game launch and player lifecycle: in-page (playerHost.js) or popup launch,
// play recording, popup-close polling, and launcher suspend/resume around the
// player, visibility changes and page unload.

function clearPlayerPoll() {
  if (state.playerPollId !== null) clearInterval(state.playerPollId);
  state.playerPollId = null;
}

// stateId: start from this save state (CONTINUE / the SAVES list).
function launchGame(game, info, systemGeneration = state.systemGeneration, { stateId = null } = {}) {
  const currentSystem = state.systems[state.currentIndex];
  if (!game.romPath || state.activeGame !== game || !currentSystem) return;
  if (!ownsSystemGeneration(systemGeneration, currentSystem.id)) return;
  if (!info.core) {
    showStatus('CORE NOT SUPPORTED — THIS SYSTEM CANNOT BE LAUNCHED.', { scope: 'system' });
    return;
  }
  // For a mapped BIOS, "checking" is not the same as "absent". PLAY is gated
  // in the UI so that awaiting does not lose user activation (popup
  // permission); this guard also blocks programmatic/stale handler calls.
  if (!isBiosReady(info, currentSystem.id)) return;
  const runtime = resolveLaunchRuntime(currentSystem.id, info.core);
  if (runtime.blocked) {
    showStatus(runtime.blocked.message, { scope: 'system' });
    return;
  }

  suspendLauncher();

  const gameId = LobbyGameIdentity.createGameId(info.core, game.romPath);
  const params = new URLSearchParams({
    core: info.core,
    system: currentSystem.id,
    rom: game.romPath,
    name: game.name,
    gameId: String(gameId),
    // Runtime selection (runtimeState.js); see player.js for the meaning.
    ejs: runtime.version,
    runtime: runtime.runtime,
  });
  if (runtime.fallback) params.set('fallback', '1');
  if (stateId) params.set('state', stateId);
  // If the BIOS file does not exist (biosStatus === 'absent') the parameter is
  // not sent at all. EmulatorJS silently skips an empty/undefined biosUrl,
  // but an invalid/404 URL makes it report "Network Error" and hang forever
  // (verified in emulator.js).
  if (info.bios && state.biosStatus === 'present') params.set('bios', `/games/bios/${state.biosFileName || info.bios.file}`);

  // Presentation settings (settingsSchema.js, player.*).
  const setting = (key) => effectiveSetting(key, currentSystem.id, game.romPath);
  const inline = setting('player.mode') !== 'popup';
  const fullscreen = setting('player.fullscreenOnLaunch') === true;
  params.set('host', inline ? 'inline' : 'popup');
  params.set('shader', String(setting('player.shader') || 'none'));
  params.set('volume', String(setting('player.volume') ?? 50));
  params.set('keep', String(setting('saves.keepStates') ?? 10));
  if (fullscreen && !inline) params.set('fullscreen', '1');

  // A console frame may need the core to draw the game to match its picture
  // (the DS screens with the hinge gap between them).
  const consoleFrame = inline && setting('player.frame') === 'console' ? installedConsoleFrame(currentSystem.id) : null;
  for (const [key, value] of Object.entries(consoleFrame?.frame.coreOptions || {})) {
    params.append('coreopt', `${key}=${value}`);
  }

  if (inline) {
    hideStatus('popup');
    clearPlayerPoll();
    state.playerWindow = null;
    state.playerOpen = true;
    recordLaunch(currentSystem.id, game.romPath);
    openInlinePlayer(`player.html?${params.toString()}`, {
      systemId: currentSystem.id,
      romPath: game.romPath,
      layout: setting('player.layout'),
      frame: setting('player.frame'),
      arcadeScreen: setting('player.arcadeScreen'),
      fullscreen,
    });
    return;
  }

  const features = 'width=1100,height=720,toolbar=no,location=no,menubar=no,status=no,scrollbars=no,resizable=yes';
  const playerWindow = window.open(`player.html?${params.toString()}`, 'lobby240p_player', features);

  if (!playerWindow) {
    // The popup may have been blocked: revive the launcher immediately and
    // tell the user clearly why PLAY seemed to do nothing.
    if (!state.playerOpen) resumeLauncher();
    const message = state.activationSource === 'gamepad'
      ? 'GAMEPAD PLAY NEEDS KEYBOARD OR MOUSE CONFIRMATION — PRESS PLAY.'
      : 'POPUP BLOCKED — ALLOW POPUPS FOR THIS LOCAL SITE AND TRY AGAIN.';
    showStatus(message, {
      scope: 'popup',
    });
    return;
  }

  recordLaunch(currentSystem.id, game.romPath);

  hideStatus('popup');
  clearPlayerPoll();
  state.playerWindow = playerWindow;
  state.playerOpen = true;

  // There is no reliable 'close' event for a popup (even same-origin), so its
  // .closed property is polled, the standard approach for popup windows.
  // (Requiring two consecutive confirmations is no longer necessary now that
  // the server sends matching COOP headers for index.html and player.html,
  // but it stays as harmless extra insurance.)
  let closedConfirmCount = 0;
  state.playerPollId = setInterval(() => {
    if (playerWindow.closed) {
      closedConfirmCount++;
      if (closedConfirmCount >= 2) {
        if (state.playerWindow !== playerWindow) return;
        clearPlayerPoll();
        state.playerWindow = null;
        state.playerOpen = false;
        resumeLauncher();
      }
    } else {
      closedConfirmCount = 0; // it was a one-off false positive; reset
    }
  }, 500);
}

// Lobby240p's practical play boundary is a started in-page player or a
// successfully created/claimed player window. Selection, previews, and
// popup-blocked attempts do not count. Persistence is secondary: even an
// unexpected storage failure cannot stop the already-successful launch.
function recordLaunch(systemId, romPath) {
  try {
    LobbyLibraryState.recordPlay(systemId, romPath);
  } catch (error) {
    // libraryState normally contains storage errors; keep launch independent.
  }
}

// Gives EmulatorJS as much CPU/GPU as possible (important for heavy CD-based
// games): stops the preview video, fully shuts down the CRT shader and its
// requestAnimationFrame loop, and releases the video element's media
// (src="" + load()).
function suspendLauncher() {
  state.gamepadNavigation?.suspend();
  ++state.mediaGeneration;
  setPreviewSoundBlocked(false);
  el.gameVideo.onended = null;
  el.gameVideo.onerror = null;
  el.gameVideo.pause();
  window.CRTVideoEffect?.detach();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  el.gameVideo.classList.remove('visible');
}

// When returning to the launcher (popup closed or tab visible again), rebuilds
// the video + CRT shader from scratch if a game is still selected.
function resumeLauncher() {
  state.gamepadNavigation?.resume();
  if (state.activeGame) selectGame(state.activeGame, state.systemGeneration);
}

// splash.js owns the entry transition and emits this only after its fade has
// completed. Re-selecting the current game is safe because selectGame validates
// the active system generation before starting preview/CRT work.
window.addEventListener('lobby:entered', () => {
  if (!state.playerOpen && state.activeGame) {
    selectGame(state.activeGame, state.systemGeneration);
  }
});

// Extra safety net: even when the user switches to another tab/app instead of
// the popup, heavy work stops while the launcher is hidden and is refreshed
// on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendLauncher();
  } else if (!state.playerOpen) {
    resumeLauncher();
  }
});

// Release resources (WebGL context, video) cleanly when the launcher tab or
// window is closed or reloaded.
function cleanupLauncher() {
  clearPlayerPoll();
  suspendLauncher();
  state.gamepadNavigation?.destroy();
  state.gamepadNavigation = null;
}
window.addEventListener('pagehide', suspendLauncher);
window.addEventListener('beforeunload', cleanupLauncher);
