// SETTINGS → GAMES NOT FOUND (1.2): the games with a history, a Favorite,
// saves … whose file is gone, and the files each may be now
// (/api/lost-games). ENTER on a game opens its files, ENTER on a file joins
// the two: everything of the game goes to the file. So no game is joined with
// one press, and none together with others. The section is there when a game
// is lost; LIBRARY HEALTH counts them.

const LOST_MATCHES = Object.freeze({
  content: { value: 'FOUND', tone: 'ok', one: 'The same file under a new name.', many: 'The same file, more than once.' },
  name: { value: 'SAME NAME', tone: 'warn', one: 'Only the name is the same: check that it is this game.', many: 'Only the name is the same: check which one is this game.' },
  title: { value: 'SIMILAR NAME', tone: 'warn', one: 'Only the title is the same; it may be another version.', many: 'Only the title is the same; they may be other versions.' },
});
const LOST_ARCADE_CORES = Object.freeze(['arcade', 'mame2003']);

// The open SETTINGS screen's: answer (of the server, null before it came),
// opened (the game whose files are shown), joining, message (the last
// joining, { title, text }).
function lostGamesView(screen = state.settingsScreen) {
  screen.lost ||= { answer: null, loading: null, opened: null, joining: false, message: null };
  return screen.lost;
}

async function fetchLostGames() {
  try {
    const answer = await readJsonResponse(await fetch('/api/lost-games'), 'Lost games');
    if (!Array.isArray(answer?.games)) throw createLoadError('shape', 'The lost games have an unexpected shape');
    // Those with a file to join with first; each part as the server sorts it.
    const games = [...answer.games.filter((game) => game.match), ...answer.games.filter((game) => !game.match)];
    return { ...answer, games };
  } catch (error) {
    console.error('The lost games could not be read:', error);
    return null;
  }
}

// For the section and LIBRARY HEALTH of one opening of SETTINGS: asked once,
// and again after a joining (fresh). Resolves to the answer, or null.
function loadLostGames(screen = state.settingsScreen, { fresh = false } = {}) {
  if (!screen) return fetchLostGames();
  const view = lostGamesView(screen);
  if (fresh || !view.loading) {
    const loading = fetchLostGames().then((answer) => {
      if (view.loading !== loading) return view.loading;
      if (answer) view.answer = answer;
      else if (!fresh) view.loading = null; // the next one asks again
      if (screen.health?.report && answer) screen.health.report.lostGames = answer;
      if (state.settingsScreen === screen) refreshSettingsScreen();
      return answer;
    });
    view.loading = loading;
  }
  return view.loading;
}

const lostGameName = (game) => game.romPath.split('/').pop().replace(/\.[^.]+$/, '');
const shortRomPath = (romPath) => romPath.replace(/^\/games\/roms\//, '');

// What is kept for a game: "★ Favorite · 12 plays · 3 h 40 min · 4 saves".
function lostGameHas(has) {
  const count = (number, noun) => (number ? `${number} ${noun}${number === 1 ? '' : 's'}` : null);
  return [
    has.favorite ? '★ Favorite' : null,
    count(has.playCount, 'play'),
    has.playTime >= 30 ? formatPlayTime(has.playTime).toLowerCase() : null,
    count(has.saves, 'save'),
    count(has.collections, 'collection'),
    count(has.settings, 'setting'),
  ].filter(Boolean).join(' · ');
}

// ---------- rows ----------

// Shown while a game is lost, and after the last was joined until SETTINGS
// closes.
function lostGamesVisible(level) {
  const view = state.settingsScreen?.lost;
  return level === 'global' && !!view && (!!view.answer?.games.length || view.joining || !!view.message);
}

// Beside the section's name: the games, also while one's files are shown.
function lostGamesCount() {
  return lostGamesView().answer?.games.length || 0;
}

function lostGameFacts(game, file = null) {
  const files = file ? [file] : game.files;
  return [
    ['System', getSystemInfo(game.systemId).label],
    ['Was', shortRomPath(game.romPath)],
    ...files.map((entry, index) => [index ? '' : 'Now', shortRomPath(entry.romPath)]),
    ['You have', lostGameHas(game.has)],
    ...(file?.has ? [['The file has', `${lostGameHas(file.has)}: both are kept`]] : []),
  ];
}

function lostGameNote(game) {
  const match = LOST_MATCHES[game.match];
  return match ? { text: game.files.length > 1 ? match.many : match.one, tone: match.tone } : null;
}

function lostGamesKeys(what) {
  return (gamepad) => [what && `${gamepad ? 'A' : 'ENTER'} ${what}`, gamepad ? 'B BACK' : 'ESC BACK'].filter(Boolean).join(' · ');
}

function lostGamesRows() {
  const view = lostGamesView();
  if (view.opened) return lostGameFileRows(view);
  const games = view.answer?.games || [];
  if (!games.length) {
    return [{ type: 'action', label: 'NO GAME IS LOST', value: 'OK', className: 'is-folder-ok', help: 'Every game you played or saved has its file.', keysText: lostGamesKeys(null), run() {} }];
  }
  const firstWithout = games.find((game) => !game.match);
  return games.map((game) => {
    const match = LOST_MATCHES[game.match];
    const arcade = LOST_ARCADE_CORES.includes(getSystemInfo(game.systemId).core);
    return {
      type: 'action',
      label: lostGameName(game),
      value: !match ? 'NO MATCH' : game.files.length > 1 ? `${game.files.length} FILES` : match.value,
      className: game === firstWithout ? 'is-lost-rest' : match ? `is-folder-${match.tone}` : 'is-folder-dim',
      facts: lostGameFacts(game),
      note: lostGameNote(game),
      help: match ? null : `No file in your library matches.${arcade ? ' An arcade game is known by the name of its zip, so it needs its old name.' : ''} Nothing is deleted: when the file is back in its place, the game has everything again.`,
      keysText: lostGamesKeys(match ? 'CHOOSE THE FILE' : null),
      run: () => { if (match) openLostGame(game); },
    };
  });
}

function lostGameFileRows(view) {
  const game = view.opened;
  return [
    ...game.files.map((file) => ({
      type: 'action',
      label: shortRomPath(file.romPath),
      value: view.joining ? '…' : 'JOIN',
      className: 'is-lost-file',
      title: lostGameName(game),
      facts: lostGameFacts(game, file),
      note: lostGameNote(game),
      help: `JOIN gives this file the saves, the play history and the rest. ${file.has?.saves
        ? 'If both have an in-game save, the game starts with the old one, and the other stays in its GAME MENU. ' : ''}The file itself is not changed. This cannot be undone.`,
      keysText: lostGamesKeys('JOIN'),
      run: () => joinLostGame(game, file),
    })),
    { type: 'action', label: 'CANCEL', value: 'BACK', help: 'Back to the list; nothing changes.', keysText: lostGamesKeys('BACK TO THE LIST'), run: lostGamesBack },
  ];
}

function lostGamesBanner() {
  const view = lostGamesView();
  if (view.opened) return { title: lostGameName(view.opened), text: view.joining ? 'Joining…' : 'Which file is this game now?' };
  return view.message || {
    title: 'RENAMED OR MOVED?',
    text: 'The files of these games are gone. Join a game with its file, and what you have of it comes back.',
  };
}

// The help bar's words for ENTER.
function lostGamesHelpBar() {
  return state.settingsScreen?.lost?.opened ? 'lost-files' : 'lost-games';
}

function openLostGame(game) {
  Object.assign(lostGamesView(), { opened: game, message: null });
  state.settingsScreen.row = 0;
  renderSettingsScreen();
}

// B / Esc on the files: back to the list, on the game. False on the list.
function lostGamesBack() {
  const view = state.settingsScreen?.lost;
  if (!view?.opened) return false;
  if (view.joining) return true;
  state.settingsScreen.row = Math.max(0, view.answer.games.indexOf(view.opened));
  view.opened = null;
  renderSettingsScreen();
  return true;
}

// ---------- joining ----------

// The server changes files that this page holds too. What waits to be saved
// is saved first, and the files are read again afterwards; otherwise the next
// save of the collections would be refused as another tab's.
async function savedBeforeJoining() {
  if (!tabGuard.isActive() || libraryStateSync.mode !== 'server') return false;
  if (libraryStateSync.saveTimer !== null || libraryStateSync.failureReported) {
    if (!(await flushLibraryState())) return false;
  }
  await Promise.all([libraryStateSync.saving, state.customCollections.saving]);
  return tabGuard.isActive() && !libraryStateSync.failureReported;
}

const LOST_JOIN_ERRORS = Object.freeze({
  'not-a-match': 'The library has changed since; the list was read again.',
  damaged: 'A file in settings/ cannot be read: see LIBRARY HEALTH.',
  'damaged-index': 'The list of its saves (index.json in saves/) cannot be read.',
});

function joinLostGame(game, file) {
  const screen = state.settingsScreen;
  const view = lostGamesView(screen);
  if (view.joining) return Promise.resolve(false);
  return withoutRestart(async () => {
    view.joining = true;
    refreshSettingsScreen();
    const name = lostGameName(game);
    let message = null;
    let joined = false;
    try {
      if (!(await savedBeforeJoining())) {
        message = { title: 'NOT JOINED', text: 'The play history could not be saved first. Check the settings/ folder, then try again.' };
      } else {
        const only = ({ systemId, romPath }) => ({ systemId, romPath });
        const response = await fetch('/api/lost-games/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: only(game), to: only(file) }),
        });
        const answer = await response.json().catch(() => ({}));
        joined = response.ok;
        message = joined
          ? { title: 'JOINED', text: `${name} is now ${shortRomPath(file.romPath)}: ${lostGameHas(game.has)}.` }
          : { title: 'NOT JOINED', text: LOST_JOIN_ERRORS[answer.code] || 'Nothing is lost; check the server and the disk, then try again.' };
      }
    } catch (error) {
      console.error('The game could not be joined:', error);
      message = { title: 'NOT JOINED', text: 'The server did not answer. Nothing is lost; try again.' };
    }
    // Also after a failure: a part may have moved already.
    await Promise.all([loadLibraryState(), loadCustomCollections(), loadSettings()]);
    await loadLostGames(screen, { fresh: true });
    Object.assign(view, { joining: false, opened: null, message });
    if (state.settingsScreen === screen && currentSettingsSection()?.id === 'games-not-found') screen.row = 0;
    refreshSettingsScreen();
    // The cards (Favorites, Last Played) and the selection behind SETTINGS.
    if (joined) await init({ cardId: state.systems[state.currentIndex]?.id || null });
    refreshSettingsScreen();
    return joined;
  });
}

// ---------- LIBRARY HEALTH ----------

function appendLostGamesDiagnostics(root, answer) {
  if (!answer) {
    appendDiagnosticSection(root, 'GAMES NOT FOUND', [toned('YOUR GAMES COULD NOT BE CHECKED — CHECK THE SERVER.', 'error')]);
    return;
  }
  const { games, notConnected, notDownloaded, complete } = answer;
  const matched = games.filter((game) => game.match).length;
  appendDiagnosticSection(root, 'GAMES NOT FOUND', [
    games.length
      ? toned(`${countOf(games.length, 'GAME')} YOU PLAYED OR SAVED ${games.length === 1 ? 'IS NOT WHERE IT WAS' : 'ARE NOT WHERE THEY WERE'}`, 'warn')
      : toned('EVERY GAME YOU PLAYED OR SAVED HAS ITS FILE', 'ok'),
  ], [
    ...(matched ? [toned(`${matched} MAY BE ANOTHER FILE NOW: SEE GAMES NOT FOUND, THE NEXT SECTION`, 'hint')] : []),
    ...(notConnected ? [`${countOf(notConnected, 'GAME')} IN A FOLDER THAT IS NOT CONNECTED OR READABLE: NOT COUNTED`] : []),
    ...(notDownloaded ? [toned(`${countOf(notDownloaded, 'FILE')} NOT DOWNLOADED FROM THE CLOUD: COMPARED BY NAME ONLY`, 'hint')] : []),
    ...(complete === false ? [toned('A FILE IN settings/ OR saves/ COULD NOT BE READ: GAMES MAY BE MISSING HERE', 'warn')] : []),
  ]);
}
