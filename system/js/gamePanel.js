// Game panel: selected-game rendering, preview media (video, artwork
// fallbacks, CRT attach), metadata chips and the Favorite button.

function setFavoriteButtonState(favorite, disabled = false) {
  el.favoriteBtn.disabled = disabled;
  el.favoriteBtn.setAttribute('aria-pressed', favorite ? 'true' : 'false');
  el.favoriteBtn.setAttribute('aria-label', favorite
    ? 'Remove selected game from favorites'
    : 'Add selected game to favorites');
  el.favoriteBtn.textContent = favorite ? '★' : '☆';
}

function updateFavoriteButton(game, systemGeneration = state.systemGeneration) {
  const currentSystem = state.systems[state.currentIndex];
  if (!game || state.activeGame !== game || !currentSystem ||
      !ownsSystemGeneration(systemGeneration, currentSystem.id)) return;
  let favorite = false;
  try {
    favorite = LobbyLibraryState.isFavorite(activeGameSystemId(game), game.romPath);
  } catch (error) {
    favorite = false;
  }
  setFavoriteButtonState(favorite, false);
}

function toggleActiveFavorite() {
  if (state.discoveryMode === 'favorites') {
    const generation = state.systemGeneration;
    const entry = state.discoveryEntries[state.activeDiscoveryIndex];
    if (!entry?.record) return;
    let favorite = null;
    try {
      favorite = LobbyLibraryState.toggleFavorite(entry.record.systemId, entry.record.romPath);
    } catch (error) {
      favorite = null;
    }
    if (favorite !== false || state.discoveryMode !== 'favorites' ||
        generation !== state.systemGeneration) return;
    const entries = state.discoveryEntries.filter((candidate) => candidate !== entry);
    if (entries.length === 0) {
      showDiscoveryEmpty('favorites', 'NO FAVORITES YET — MARK A GAME WITH ☆ (F).');
      return;
    }
    renderDiscoveryEntries('favorites', entries, generation);
    return;
  }

  const game = state.activeGame;
  const currentSystem = state.systems[state.currentIndex];
  const generation = state.systemGeneration;
  if (!game?.romPath || !currentSystem || !ownsSystemGeneration(generation, currentSystem.id)) return;

  let favorite = null;
  try {
    favorite = LobbyLibraryState.toggleFavorite(activeGameSystemId(game), game.romPath);
  } catch (error) {
    favorite = null;
  }
  if (favorite === null || state.activeGame !== game ||
      !ownsSystemGeneration(generation, currentSystem.id)) return;
  setFavoriteButtonState(favorite, false);
}

el.favoriteBtn.addEventListener('click', toggleActiveFavorite);

// Fully resets the video/image area: clears the previous game's video event
// handlers, stops and hides the video and removes the image.
function resetGameMedia() {
  const generation = ++state.mediaGeneration;
  el.gameVideo.onended = null;
  el.gameVideo.onerror = null;
  el.gameVideo.pause();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  el.gameVideo.classList.remove('visible');
  el.gameMedia.style.backgroundImage = '';
  el.gameMedia.classList.remove('has-image');
  el.gameMedia.textContent = '🎮';
  window.CRTVideoEffect?.detach();
  return generation;
}

function artworkCandidates(game) {
  return [...new Set([game.image, game.thumbnail, game.marquee].filter(Boolean))];
}

function showGamePlaceholder(game, mediaGeneration) {
  if (!ownsMediaGeneration(mediaGeneration, game)) return;
  el.gameMedia.style.backgroundImage = '';
  el.gameMedia.textContent = '🎮';
  el.gameMedia.classList.remove('has-image');
}

function showGameImage(game, mediaGeneration, candidates = artworkCandidates(game), index = 0) {
  if (!ownsMediaGeneration(mediaGeneration, game)) return;
  if (index >= candidates.length) {
    showGamePlaceholder(game, mediaGeneration);
    return;
  }

  const imageUrl = encodeUrlPath(candidates[index]);
  const preload = new Image();
  preload.onload = () => {
    if (!ownsMediaGeneration(mediaGeneration, game)) return;
    el.gameMedia.style.backgroundImage = `url("${imageUrl}")`;
    el.gameMedia.textContent = '';
    el.gameMedia.classList.add('has-image');
  };
  preload.onerror = () => {
    if (!ownsMediaGeneration(mediaGeneration, game)) return;
    showGameImage(game, mediaGeneration, candidates, index + 1);
  };
  preload.src = imageUrl;
}

// Safari (and Chrome without prior interaction) refuse unmuted autoplay when
// play() does not run inside a click or key press. The preview then plays
// muted and the next click or key press anywhere turns the sound on; after
// that the browser lets this video element play with sound.
function setPreviewSoundBlocked(blocked) {
  state.previewSoundBlocked = blocked;
  el.soundHint.classList.toggle('visible', blocked);
}

function unlockPreviewSound() {
  if (!state.previewSoundBlocked) return;
  setPreviewSoundBlocked(false);
  if (el.gameVideo.getAttribute('src') && !el.gameVideo.paused) el.gameVideo.muted = false;
}
document.addEventListener('pointerdown', unlockPreviewSound, true);
document.addEventListener('keydown', unlockPreviewSound, true);

function fallbackFromVideo(game, mediaGeneration, videoUrl) {
  if (!ownsMediaGeneration(mediaGeneration, game) || el.gameVideo.getAttribute('src') !== videoUrl) return;
  setPreviewSoundBlocked(false);
  window.CRTVideoEffect?.detach();
  el.gameVideo.classList.remove('visible');
  showGameImage(game, mediaGeneration);
}

// Starts the preview video. With sound enabled, browsers may still refuse
// unmuted autoplay; the video then retries muted before falling back to art.
function playPreviewVideo(game, mediaGeneration, { crt, audio }) {
  const videoUrl = encodeUrlPath(game.video);
  const stillCurrent = () => ownsMediaGeneration(mediaGeneration, game) &&
    el.gameVideo.getAttribute('src') === videoUrl;
  el.gameVideo.loop = false;
  el.gameVideo.muted = !audio;
  setPreviewSoundBlocked(false);
  el.gameVideo.onended = () => fallbackFromVideo(game, mediaGeneration, videoUrl);
  el.gameVideo.onerror = () => fallbackFromVideo(game, mediaGeneration, videoUrl);
  el.gameVideo.src = videoUrl;
  el.gameVideo.classList.add('visible');

  const start = (allowMutedRetry) => {
    try {
      Promise.resolve(el.gameVideo.play()).then(() => {
        if (!stillCurrent()) return;
        if (audio && el.gameVideo.muted) setPreviewSoundBlocked(true);
        if (crt) window.CRTVideoEffect?.attach(el.gameVideo);
      }).catch(() => {
        if (allowMutedRetry && stillCurrent()) {
          el.gameVideo.muted = true;
          start(false);
        } else {
          fallbackFromVideo(game, mediaGeneration, videoUrl);
        }
      });
    } catch (e) {
      fallbackFromVideo(game, mediaGeneration, videoUrl);
    }
  };
  start(!el.gameVideo.muted);
}

// The preview of the selected game: when a video exists (and autoplay is on)
// it is shown instead of the image and plays once to the end (no loop); when
// it ends or fails to load, the image is shown and stays. The library may
// finish loading beneath the entry artwork, but media decode, autoplay and
// CRT work wait until the user enters the launcher (the lobby:entered
// handler selects again), and a screen (e.g. SETTINGS) covering the panel
// holds it until it closes (restartGamePreview).
function startGamePreview(game, mediaGeneration, systemId) {
  if (isLauncherInputBlocked() || isScreenOpen()) return;
  if (game.video && effectiveSetting('preview.autoplay', systemId)) {
    playPreviewVideo(game, mediaGeneration, {
      crt: effectiveSetting('preview.crt', systemId),
      audio: effectiveSetting('preview.audio'),
    });
  } else {
    showGameImage(game, mediaGeneration);
  }
}

// Starts the selected game's preview again (e.g. after a screen closed),
// with the current preview settings, without reloading anything else.
function restartGamePreview() {
  const game = state.activeGame;
  const systemId = activeGameSystemId(game);
  if (!game || !systemId || state.playerOpen) return;
  startGamePreview(game, resetGameMedia(), systemId);
}

// Stops the preview (video, sound, CRT effect) and releases the video's
// media; the next selectGame starts it again.
function stopPreviewMedia() {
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

function selectGame(game, systemGeneration = state.systemGeneration) {
  if (!game) { clearGamePanel(); return; }
  const currentSystem = state.systems[state.currentIndex];
  if (!currentSystem || !ownsSystemGeneration(systemGeneration, currentSystem.id)) return;
  if (!state.filteredGames.includes(game)) return;

  state.activeGame = game;
  const systemId = activeGameSystemId(game);
  const mediaGeneration = resetGameMedia();
  // The remembered selection is the carousel's: the card and its game (and,
  // on a collection card, the game's own system).
  LobbyLibraryState.setSelection(currentSystem.id, game.romPath,
    isCollectionCard(currentSystem) ? systemId : null);
  updateFavoriteButton(game, systemGeneration);

  // A sidebar view (e.g. SETTINGS) may own the list while the game stays shown.
  if (!state.discoveryMode) setActiveListRow(state.filteredGames.indexOf(game));

  followGameBios(systemId);
  startGamePreview(game, mediaGeneration, systemId);

  el.gameTitle.textContent = game.name;
  el.gameTitle.setAttribute('title', game.name);
  el.gameDesc.textContent = game.desc || 'No description available.';

  const info = getSystemInfo(systemId);
  const items = [
    ['Rating', `<span class="stars">${ratingToStars(game.rating)}</span>`],
    ['Released', escapeHtml(formatYear(game.releaseDate))],
    ['Players', escapeHtml(game.players || '—')],
    ['Genre', escapeHtml(game.genre || '—')],
  ];
  el.gameMeta.innerHTML = items.map(([label, value]) => metaChip(label, value)).join('');

  el.playBtn.onclick = () => launchGame(game, info, systemGeneration);
  updatePlayAvailability();
  refreshSaveButtons(game);
}

function metaChip(label, valueHtml) {
  return `
    <div class="meta-chip">
      <div class="meta-chip-label">${label}</div>
      <div class="meta-chip-value">${valueHtml}</div>
    </div>
  `;
}

function formatYear(rawDate) {
  if (!rawDate) return '—';
  const match = String(rawDate).match(/^(\d{4})/);
  return match ? match[1] : rawDate;
}

function ratingToStars(rating) {
  const r = Number(rating) || 0;
  const fiveScale = r <= 1 ? r * 5 : r;
  const filled = Math.max(0, Math.min(5, Math.round(fiveScale)));
  return '★'.repeat(filled) + `<span class="dim">${'★'.repeat(5 - filled)}</span>`;
}
