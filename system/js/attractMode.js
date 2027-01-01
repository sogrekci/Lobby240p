// The attract mode (1.2): after some minutes without input (ui.attractMode) the
// launcher shows preview videos of random games, large, one after another,
// with the game's picture and facts beside them. Enter / A or a click goes to
// the game in its system's list, and does not start it; ← → or the wheel show
// another game; anything else goes back to where the user was.
//
// It lies over the page and owns the input like a screen (screenHost.js), but
// is not opened as one: the list, its search and an open card stay as they are.
// A timer looks once a second whether it may start or has to end.

const ATTRACT_TICK_MS = 1000;
const ATTRACT_LENGTH_MS = 30 * 60 * 1000; // then the display may sleep
const ATTRACT_VIDEO_MS = 60 * 1000; // of a long (or stuck) video
const ATTRACT_TRIES = 20; // videos that cannot be shown, one after another
const ATTRACT_RECENT = 50; // games that do not come again soon
// How ScreenScraper names a BIOS or a test program in a gamelist.
const NOT_A_GAME = /^ZZZ\(notgame\)/i;
const ATTRACT_MOUSE_PX = 40; // a click may move the mouse a little

const attract = {
  lastInput: Date.now(),
  spent: false, // it ended by itself, or there is nothing to show: waits for input
  preparing: false,
  turn: 0, // a newer one cancels what is being looked for
  session: null,
  mouse: null,
};

// Every key, button, click and move of the mouse.
function noteAttractInput(now = Date.now()) {
  attract.lastInput = now;
  attract.spent = false;
  if (attract.preparing) attract.turn++;
}

function attractMayRun() {
  return !document.hidden && document.hasFocus?.() !== false && !state.playerOpen && !isLauncherInputBlocked() &&
    !runtimeJobActive() && !updateJobActive() && !cheatInstallActive() && !state.demo.busy;
}

function attractTick(now = Date.now()) {
  const { session } = attract;
  if (session) {
    if (!attractMayRun()) closeAttract();
    else if (now - session.startedAt >= ATTRACT_LENGTH_MS) {
      closeAttract();
      attract.spent = true;
    } else if (session.shownAt && now - session.shownAt >= ATTRACT_VIDEO_MS) showAttractGame(1);
    return;
  }
  // The minutes count from when it may run: what is pressed in a game, or in
  // another window, is not heard here.
  if (!attractMayRun()) {
    attract.lastInput = now;
    return;
  }
  const minutes = state.settings.loaded ? Number(effectiveSetting('ui.attractMode')) : 0;
  if (!(minutes > 0) || attract.spent || attract.preparing || now - attract.lastInput < minutes * 60000) return;
  if (!isScreenOpen()) startAttract(now).catch((error) => console.error('The attract mode failed:', error));
}

// The games with a video as systems of titles of versions: a title counts
// once, however many versions of it there are.
async function attractSystems() {
  const systems = new Map();
  for (const game of await playableLibraryGames()) {
    if (!game.video || NOT_A_GAME.test(game.name)) continue;
    if (!systems.has(game.systemId)) systems.set(game.systemId, new Map());
    const titles = systems.get(game.systemId);
    const { key } = versionInfo(game);
    if (!titles.has(key)) titles.set(key, []);
    titles.get(key).push(game);
  }
  return [...systems.values()].map((titles) => [...titles.values()]);
}

// A system first, then one of its titles, then a version. A large system comes
// more often than a small one, by the root of its size: arcade would be a
// third of them all otherwise.
function pickAttractGame(systems, random = Math.random) {
  const weights = systems.map((titles) => Math.sqrt(titles.length));
  let point = random() * weights.reduce((sum, weight) => sum + weight, 0);
  const index = weights.findIndex((weight) => (point -= weight) < 0);
  const any = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  return systems.length ? any(any(systems[index < 0 ? systems.length - 1 : index])) : null;
}

// Whether a file is there and on this computer: showing one that a cloud
// folder has not downloaded would download it.
async function isMediaAtHand(rawPath) {
  if (!rawPath) return false;
  try {
    const response = await fetch(encodeUrlPath(rawPath), { method: 'HEAD' });
    return response.ok && !response.headers.get('X-Not-Downloaded');
  } catch (error) {
    return false;
  }
}

async function findAttractGame(systems, recent, stillWanted) {
  for (let tries = 0; tries < ATTRACT_TRIES && stillWanted(); tries++) {
    let game = pickAttractGame(systems);
    for (let again = 0; game && recent.includes(game.romPath) && again < 10; again++) game = pickAttractGame(systems);
    if (game && await isMediaAtHand(game.video)) return game;
  }
  return null;
}

async function startAttract(now = Date.now()) {
  const turn = ++attract.turn;
  const stillWanted = () => turn === attract.turn;
  attract.preparing = true;
  let systems = [];
  let first = null;
  try {
    systems = await attractSystems();
    first = systems.length ? await findAttractGame(systems, [], stillWanted) : null;
  } finally {
    attract.preparing = false;
  }
  if (!stillWanted() || isScreenOpen() || !attractMayRun()) return;
  if (!first) {
    attract.spent = true;
    return;
  }
  const root = screenNode('div', 'es-attract');
  const back = screenNode('div', 'es-attract-back');
  const info = screenNode('div', 'es-attract-info');
  const stage = screenNode('div', 'es-attract-stage');
  root.replaceChildren(back, info, stage);
  root.addEventListener('click', goToAttractGame);
  // The wheel is the mouse's way to another game: moving it goes back.
  root.addEventListener('wheel', (event) => {
    const session = attract.session;
    if (!session || !event.deltaY || Date.now() - session.wheelAt < 600) return;
    session.wheelAt = Date.now();
    showAttractGame(event.deltaY > 0 ? 1 : -1);
  }, { passive: true });
  attract.mouse = null;
  attract.session = { systems, root, back, info, stage, video: null, games: [first], at: -1, startedAt: now, shownAt: 0, failed: 0, wheelAt: 0 };
  stopPreviewMedia();
  screenHost.active = ATTRACT_SCREEN;
  document.body.appendChild(root);
  await showAttractGame(1);
}

// delta 1: the next game, a new one at the end; -1: the one before.
async function showAttractGame(delta) {
  const { session } = attract;
  if (!session) return;
  const turn = ++attract.turn;
  const stillShown = () => attract.session === session && attract.turn === turn;
  session.shownAt = 0;
  // The one shown stays the one ENTER goes to until the next is found.
  let at = Math.max(0, session.at + delta);
  if (at >= session.games.length) {
    const game = await findAttractGame(session.systems, session.games.slice(-ATTRACT_RECENT).map((entry) => entry.romPath), stillShown);
    if (!stillShown()) return;
    if (!game) {
      closeAttract();
      attract.spent = true;
      return;
    }
    session.games.push(game);
    at = session.games.length - 1;
  }
  const game = session.games[at];
  const picture = game.image || game.thumbnail;
  const pictureUrl = await isMediaAtHand(picture) ? encodeUrlPath(picture) : null;
  if (!stillShown()) return;
  session.at = at;
  clearAttractVideo(session);
  renderAttractInfo(session, game, pictureUrl);
  playAttractVideo(session, game, stillShown);
}

function clearAttractVideo(session) {
  window.CRTVideoEffect?.detach();
  if (session.video) {
    session.video.onended = null;
    session.video.onerror = null;
    session.video.pause();
    session.video.removeAttribute('src');
    session.video.load();
  }
  session.video = null;
  session.stage.replaceChildren();
}

// The system's logo; its name where the theme has none.
function attractSystemNode(systemId) {
  const node = screenNode('div', 'es-attract-system', getSystemInfo(systemId).label);
  const logo = new Image();
  logo.onload = () => {
    node.textContent = '';
    node.classList.add('is-logo');
    node.style.backgroundImage = `url("${logo.src}")`;
  };
  logo.src = systemLogoUrl(systemId);
  return node;
}

function renderAttractInfo(session, game, pictureUrl) {
  session.back.style.backgroundImage = pictureUrl ? `url("${pictureUrl}")` : 'none';
  const players = gamePlayersText(game);
  const facts = [formatYear(game.releaseDate), gameGenreText(game), players ? `${players} ${players === '1' ? 'PLAYER' : 'PLAYERS'}` : '']
    .filter((fact) => fact && fact !== '—');
  const nodes = [];
  if (pictureUrl) {
    const image = screenNode('img', 'es-attract-picture');
    image.alt = '';
    image.src = pictureUrl;
    nodes.push(image);
  }
  nodes.push(
    attractSystemNode(game.systemId),
    screenNode('div', 'es-attract-name', game.name),
    screenNode('div', 'es-attract-facts', facts.join(' · ')),
  );
  session.info.replaceChildren(...nodes);
}

function playAttractVideo(session, game, stillShown) {
  const video = document.createElement('video');
  const failed = () => {
    if (!stillShown()) return;
    session.failed++;
    if (session.failed < ATTRACT_TRIES) {
      showAttractGame(1);
      return;
    }
    closeAttract();
    attract.spent = true;
  };
  video.playsInline = true;
  video.muted = !effectiveSetting('preview.audio', game.systemId);
  video.onended = () => { if (stillShown()) showAttractGame(1); };
  video.onerror = failed;
  video.src = encodeUrlPath(game.video);
  session.video = video;
  session.stage.appendChild(video);
  const playing = () => {
    if (!stillShown()) return;
    session.failed = 0;
    session.shownAt = Date.now();
    if (effectiveSetting('preview.crt', game.systemId) && window.CRTVideoEffect?.attach(video)) video.classList.add('is-under');
  };
  // A browser may refuse a video with sound before the first click or key.
  Promise.resolve(video.play()).then(playing, () => {
    if (!stillShown()) return;
    video.muted = true;
    Promise.resolve(video.play()).then(playing, failed);
  });
}

// Back to the launcher as it was. preview: whether its own video goes on.
function closeAttract({ preview = true } = {}) {
  const { session } = attract;
  if (!session) return;
  attract.turn++;
  attract.session = null;
  attract.lastInput = Date.now();
  if (screenHost.active === ATTRACT_SCREEN) screenHost.active = null;
  clearAttractVideo(session);
  session.root.remove();
  if (preview && !document.hidden) restartGamePreview();
}

function goToAttractGame() {
  const { session } = attract;
  const game = session?.games[session.at];
  if (!game) return;
  closeAttract({ preview: false });
  const index = state.systems.findIndex((system) => system.id === game.systemId);
  if (index < 0) {
    restartGamePreview();
    return;
  }
  renderSystem(index, { restoreRomPath: game.romPath, reveal: true });
  playUiSound('card');
  focusLauncherList();
}

// What the gamepad's buttons and the help bar do while it shows.
const ATTRACT_SCREEN = Object.freeze({
  id: 'attract',
  commands: Object.freeze({
    primary: () => goToAttractGame(),
    left: () => { showAttractGame(-1); },
    right: () => { showAttractGame(1); },
    ...Object.fromEntries(['up', 'down', 'back', 'favorite', 'delete', 'continue', 'savePicker', 'search',
      'previousSection', 'nextSection', 'select', 'start', 'level'].map((command) => [command, () => closeAttract()])),
  }),
});

// Before every other handler: the key that ends it does nothing else.
function attractKeydown(event) {
  noteAttractInput();
  if (!attract.session || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
  if (event.ctrlKey || event.metaKey || event.altKey) {
    closeAttract();
    return;
  }
  event.preventDefault();
  event.stopPropagation?.();
  if (event.repeat) return;
  if (event.key === 'Enter') goToAttractGame();
  else if (event.key === 'ArrowRight') showAttractGame(1);
  else if (event.key === 'ArrowLeft') showAttractGame(-1);
  else closeAttract();
}

// Browsers also report a mouse that rests while the page moves under it.
function attractMouseMove(event) {
  const { mouse } = attract;
  if (!mouse) {
    attract.mouse = { x: event.screenX, y: event.screenY };
    return;
  }
  const moved = Math.hypot(event.screenX - mouse.x, event.screenY - mouse.y);
  if (moved === 0) return;
  noteAttractInput();
  if (!attract.session) attract.mouse = { x: event.screenX, y: event.screenY };
  else if (moved >= ATTRACT_MOUSE_PX) closeAttract();
}

document.addEventListener('keydown', attractKeydown, true);
document.addEventListener('mousemove', attractMouseMove, true);
document.addEventListener('pointerdown', () => noteAttractInput(), true);
document.addEventListener('wheel', () => noteAttractInput(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) closeAttract({ preview: false });
  noteAttractInput(); // the minutes begin again when the page is back
});
setInterval(attractTick, ATTRACT_TICK_MS);
