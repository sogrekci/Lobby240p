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
  playUiSound(favorite ? 'favoriteOn' : 'favoriteOff');
}

el.favoriteBtn.addEventListener('click', toggleActiveFavorite);

// A video fills the picture's area when their shapes are near (up to 15 %
// off, which nobody sees); another one (an upright arcade game, the Game
// Boy) keeps its own shape. The CSS reads the answer from data-video, which
// is there only while a video shows a picture: the artwork beneath then
// hides, or its box and logo would show cut beside an upright video.
const PREVIEW_STRETCH = 0.15;

function previewFit(areaWidth, areaHeight, videoWidth, videoHeight) {
  if (!(areaWidth > 0 && areaHeight > 0 && videoWidth > 0 && videoHeight > 0)) return null;
  const off = (areaWidth / areaHeight) / (videoWidth / videoHeight) - 1;
  return Math.abs(off) <= PREVIEW_STRETCH ? 'fill' : 'own';
}

function fitPreviewVideo() {
  if (!el.gameVideo.classList.contains('visible')) return;
  const { clientWidth, clientHeight } = el.gameMediaWrap;
  const fit = previewFit(clientWidth, clientHeight, el.gameVideo.videoWidth, el.gameVideo.videoHeight);
  if (fit) el.gameMediaWrap.dataset.video = fit;
}
el.gameVideo.addEventListener('loadeddata', fitPreviewVideo);
// A resize, or a title of another length, changes the area.
if (typeof window.ResizeObserver === 'function') {
  new window.ResizeObserver(fitPreviewVideo).observe(el.gameMediaWrap);
}

function hidePreviewVideo() {
  el.gameVideo.classList.remove('visible');
  delete el.gameMediaWrap.dataset.video;
}

// Fully resets the video/image area: clears the previous game's video event
// handlers, stops and hides the video and removes the image.
function resetGameMedia() {
  const generation = ++state.mediaGeneration;
  el.gameVideo.onended = null;
  el.gameVideo.onerror = null;
  el.gameVideo.pause();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  hidePreviewVideo();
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
  hidePreviewVideo();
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
// A selection's video waits until it has stayed PREVIEW_DELAY_MS (Phase
// 7.7b), showing the image meanwhile, so moving fast through a list plays
// no video and no sound; a newer selection (mediaGeneration) cancels it.
const PREVIEW_DELAY_MS = 400;
let previewDelayTimer = null;

function startGamePreview(game, mediaGeneration, systemId, { delay = 0 } = {}) {
  clearTimeout(previewDelayTimer);
  if (isLauncherInputBlocked() || isScreenOpen()) return;
  // A popup game leaves the launcher in use beside it: the image alone, the
  // game gets the computer (and the sound); closing it selects again.
  if (game.video && !state.playerOpen && effectiveSetting('preview.autoplay', systemId)) {
    const play = () => {
      if (!ownsMediaGeneration(mediaGeneration, game) || state.playerOpen || isLauncherInputBlocked() || isScreenOpen()) return;
      playPreviewVideo(game, mediaGeneration, {
        crt: effectiveSetting('preview.crt', systemId),
        audio: effectiveSetting('preview.audio'),
      });
    };
    if (delay > 0) {
      showGameImage(game, mediaGeneration);
      previewDelayTimer = setTimeout(play, delay);
    } else {
      play();
    }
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
  hidePreviewVideo();
}

// The title. Its row keeps the height of the logo's (es.css), so a name that
// is too high for it is written smaller, and once more if needed.
const TITLE_ROOM = 8;

function fitGameTitle() {
  const tooHigh = () => el.gameTitleLine.offsetHeight > el.gameTitleRow.clientHeight - TITLE_ROOM;
  el.gameTitle.classList.remove('is-long', 'is-longest');
  if (!tooHigh()) return;
  el.gameTitle.classList.add('is-long');
  if (tooHigh()) el.gameTitle.classList.add('is-longest');
}
// The window's size and the pixel font's arrival change how it breaks.
if (typeof window.ResizeObserver === 'function') {
  const titleObserver = new window.ResizeObserver(fitGameTitle);
  titleObserver.observe(el.gameTitleRow);
  titleObserver.observe(el.gameTitleLine);
}

function setGameTitle(text) {
  el.gameTitle.textContent = text;
  fitGameTitle();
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

  setActiveListRow(state.filteredGames.indexOf(game));

  followGameBios(systemId);
  startGamePreview(game, mediaGeneration, systemId, { delay: PREVIEW_DELAY_MS });

  setGameTitle(game.name);
  el.gameTitle.setAttribute('title', game.name);
  el.gameDesc.textContent = game.desc || 'No description available.';

  const info = getSystemInfo(systemId);
  renderGameMeta(game);

  el.playBtn.onclick = () => launchGame(game, info, systemGeneration);
  updatePlayAvailability();
  refreshSaveButtons(game);
}

function renderGameMeta(game) {
  const items = [
    ['Rating', `<span class="stars">${ratingToStars(game.rating)}</span>`],
    ['Released', escapeHtml(formatYear(game.releaseDate))],
    ['Players', escapeHtml(gamePlayersText(game) || '—')],
    ['Genre', escapeHtml(gameGenreText(game) || '—')],
  ];
  el.gameMeta.innerHTML = items.map(([label, value]) => metaChip(label, value)).join('');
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
